import { isEqual } from 'lodash'
import { valuesAtPath } from '../utils/valuePaths'
import type { PortmanAssertion, ValueCheck } from '../core/model'
import { createSchemaValidator } from '../core/schemaValidator'
import { statusRangeBounds } from '../core/statusRanges'

export interface NativeResponse {
  status: number
  elapsedMs: number
  headers: Record<string, string>
  text: string
  body: unknown
}

export interface AssertionResult {
  name: string
  passed: boolean
  skipped?: boolean
  /** The check could not execute because the request did not complete. */
  notRun?: boolean
  error?: string
  warnings?: string[]
}

function checkValue(value: any, input: ValueCheck, variables: Record<string, unknown>): boolean {
  const resolve = (entry: any): any => {
    if (Array.isArray(entry)) return entry.map(resolve)
    if (typeof entry !== 'string') return entry
    const exact = /^\{\{([^{}]+)\}\}$/.exec(entry)
    if (exact && exact[1] in variables) {
      const raw = variables[exact[1]]
      if (typeof raw !== 'string') return raw
      if (typeof value === 'number' && raw.trim() !== '' && Number.isFinite(Number(raw)))
        return Number(raw)
    }
    return entry.replace(/\{\{([^{}]+)\}\}/g, (_match, key: string) => {
      if (!(key in variables)) throw new Error('Unresolved variable: ' + key)
      const raw = variables[key]
      return typeof raw === 'string' ? raw : (JSON.stringify(raw) ?? '')
    })
  }
  const check: ValueCheck = {
    ...input,
    ...('equals' in input ? { equals: resolve(input.equals) } : {}),
    ...(input.contains !== undefined ? { contains: resolve(input.contains) } : {}),
    ...(input.oneOf ? { oneOf: resolve(input.oneOf) } : {}),
    ...(input.length !== undefined ? { length: Number(resolve(input.length)) } : {}),
    ...(input.minLength !== undefined ? { minLength: Number(resolve(input.minLength)) } : {}),
    ...(input.maxLength !== undefined ? { maxLength: Number(resolve(input.maxLength)) } : {})
  }
  if (check.custom) throw new Error('Custom assertion chains require a runtime script engine')
  if (check.exists !== undefined && (value !== undefined) !== check.exists) return false
  if ('equals' in check && !isEqual(value, check.equals)) return false
  if (check.contains !== undefined && !(typeof value === 'string' || Array.isArray(value)))
    return false
  if (check.contains !== undefined && !value.includes(check.contains)) return false
  if (check.oneOf && !check.oneOf.some(option => isEqual(value, option))) return false
  if (check.length !== undefined && value?.length !== Number(check.length)) return false
  if (check.minLength !== undefined && !(value?.length >= Number(check.minLength))) return false
  if (check.maxLength !== undefined && !(value?.length <= Number(check.maxLength))) return false
  return true
}

export function evaluateAssertion(
  assertion: PortmanAssertion,
  response: NativeResponse,
  variables: Record<string, unknown> = {}
): AssertionResult {
  let passed = false
  let failure = 'Assertion failed'
  const warnings: string[] = []
  try {
    switch (assertion.type) {
      case 'status':
        failure = 'Expected status ' + assertion.code + ', received ' + response.status
        if (typeof assertion.code === 'string') {
          const [minimum, maximum] = statusRangeBounds(assertion.code)
          passed = response.status >= minimum && response.status <= maximum
        } else passed = response.status === assertion.code
        break
      case 'time':
        failure =
          'Expected response time below ' +
          assertion.maxMs +
          ' ms, received ' +
          response.elapsedMs +
          ' ms'
        passed = response.elapsedMs < assertion.maxMs
        break
      case 'header': {
        failure = 'Header check failed: ' + assertion.header
        const name = assertion.header.toLowerCase()
        const key = Object.keys(response.headers).find(header => header.toLowerCase() === name)
        if (assertion.whenPresent && key === undefined)
          return { name: assertion.name, passed: true, skipped: true }
        if (key === undefined) failure = 'Header ' + assertion.header + ' is missing'
        passed = checkValue(
          key === undefined ? undefined : response.headers[key],
          assertion.check,
          variables
        )
        break
      }
      case 'body': {
        failure = 'Response body check failed at ' + (assertion.path || '.')
        const { wildcard, values: selected } = valuesAtPath(response.body, assertion.path)
        const values =
          'match' in assertion
            ? selected.filter(value => isEqual(value, assertion.match))
            : selected
        if (assertion.whenPresent && (wildcard ? values.length === 0 : values[0] === undefined))
          return { name: assertion.name, passed: true, skipped: true }
        if (!wildcard) passed = checkValue(values[0], assertion.check, variables)
        else if (assertion.check.exists === false)
          passed = values.every(value => value === undefined)
        else passed = values.some(value => checkValue(value, assertion.check, variables))
        break
      }
      case 'json':
        failure = 'Response is not valid JSON'
        passed = response.body !== undefined
        break
      case 'empty':
        failure = 'Expected an empty response body'
        passed = response.text.length === 0
        break
      case 'json-schema': {
        failure = 'Response does not match the JSON schema'
        const { ajv, normalized, fallbackPatterns, unsupportedPatterns, ignoredFormats } =
          createSchemaValidator(assertion.schema, assertion.unknownFormats)
        if (unsupportedPatterns.length)
          throw new Error('Unsupported schema patterns: ' + JSON.stringify(unsupportedPatterns))
        if (fallbackPatterns.length)
          warnings.push(
            'Using standard regular expression mode: ' + JSON.stringify(fallbackPatterns)
          )
        if (ignoredFormats.length)
          warnings.push('Unknown schema formats are not validated: ' + ignoredFormats.join(', '))
        const validate = ajv.compile(normalized)
        passed = response.body !== undefined && Boolean(validate(response.body))
        if (response.body === undefined) failure = 'Response is not valid JSON'
        else if (!passed && validate.errors?.length) {
          const error = validate.errors[0]
          failure =
            (error.instancePath ? error.instancePath + ': ' : '') +
            (error.message || 'Schema validation failed')
        }
        break
      }
    }
    return {
      name: assertion.name,
      passed,
      ...(!passed ? { error: failure } : {}),
      ...(warnings.length ? { warnings } : {})
    }
  } catch (error) {
    return { name: assertion.name, passed: false, error: (error as Error).message }
  }
}
