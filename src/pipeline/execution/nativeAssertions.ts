import Ajv, { ValidateFunction } from 'ajv'
import Ajv2020 from 'ajv/dist/2020'
import addFormats from 'ajv-formats'
import { isEqual } from 'lodash'
import { valuesAtPath } from '../core/valuePaths'
import type { PortmanAssertion, ValueCheck } from '../core/model'
import { normalizeJsonSchema } from '../core/schema'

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
  error?: string
}

function checkValue(value: any, input: ValueCheck, variables: Record<string, string>): boolean {
  const resolve = (entry: any): any => {
    if (Array.isArray(entry)) return entry.map(resolve)
    if (typeof entry !== 'string') return entry
    const exact = /^\{\{([^{}]+)\}\}$/.exec(entry)
    if (exact && typeof value === 'number' && exact[1] in variables) {
      const raw = variables[exact[1]]
      if (raw.trim() !== '' && Number.isFinite(Number(raw))) return Number(raw)
    }
    return entry.replace(/\{\{([^{}]+)\}\}/g, (_match, key: string) => {
      if (!(key in variables)) throw new Error('Unresolved variable: ' + key)
      return variables[key]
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

function compileSchema(schema: unknown, unknownFormats: string[] = []): ValidateFunction {
  const normalized: any = normalizeJsonSchema(schema)
  const modern =
    normalized?.$schema?.includes('2020-12') ||
    /"(prefixItems|unevaluatedProperties|unevaluatedItems|dependentSchemas)"/.test(
      JSON.stringify(normalized)
    )
  const Validator = modern ? Ajv2020 : Ajv
  const ajv = new Validator({
    allErrors: true,
    strict: false,
    logger: {
      log: () => {},
      error: () => {},
      warn: message => {
        throw new Error(String(message))
      }
    }
  })
  addFormats(ajv, { keywords: false })
  for (const format of unknownFormats) if (!ajv.formats[format]) ajv.addFormat(format, true)
  return ajv.compile(normalized)
}

export function evaluateAssertion(
  assertion: PortmanAssertion,
  response: NativeResponse,
  variables: Record<string, string> = {}
): AssertionResult {
  let passed = false
  let failure = 'Assertion failed'
  try {
    switch (assertion.type) {
      case 'status':
        failure = 'Expected status ' + assertion.code + ', received ' + response.status
        passed =
          assertion.code === '2xx'
            ? response.status >= 200 && response.status <= 299
            : response.status === assertion.code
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
        const validate = compileSchema(assertion.schema, assertion.unknownFormats)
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
    return passed
      ? { name: assertion.name, passed }
      : { name: assertion.name, passed, error: failure }
  } catch (error) {
    return { name: assertion.name, passed: false, error: (error as Error).message }
  }
}
