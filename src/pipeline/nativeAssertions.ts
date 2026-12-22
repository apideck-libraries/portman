import Ajv, { ValidateFunction } from 'ajv'
import Ajv2020 from 'ajv/dist/2020'
import addFormats from 'ajv-formats'
import { isEqual } from 'lodash'
import { valuesAtPath } from './valuePaths'
import type { PortmanAssertion, ValueCheck } from './model'
import { normalizeJsonSchema } from './render'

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

function checkValue(value: any, check: ValueCheck): boolean {
  if (check.custom) throw new Error('Custom assertion chains require a runtime script engine')
  if (check.exists !== undefined && (value !== undefined) !== check.exists) return false
  if ('equals' in check && !isEqual(value, check.equals)) return false
  if (check.contains !== undefined && !(typeof value === 'string' || Array.isArray(value)))
    return false
  if (check.contains !== undefined && !value.includes(check.contains)) return false
  if (check.oneOf && !check.oneOf.some(option => isEqual(value, option))) return false
  if (check.length !== undefined && value?.length !== check.length) return false
  if (check.minLength !== undefined && !(value?.length >= check.minLength)) return false
  if (check.maxLength !== undefined && !(value?.length <= check.maxLength)) return false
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
  response: NativeResponse
): AssertionResult {
  let passed = false
  try {
    switch (assertion.type) {
      case 'status':
        passed =
          assertion.code === '2xx'
            ? response.status >= 200 && response.status <= 299
            : response.status === assertion.code
        break
      case 'time':
        passed = response.elapsedMs < assertion.maxMs
        break
      case 'header': {
        const name = assertion.header.toLowerCase()
        const key = Object.keys(response.headers).find(header => header.toLowerCase() === name)
        if (assertion.whenPresent && key === undefined)
          return { name: assertion.name, passed: true, skipped: true }
        passed = checkValue(key === undefined ? undefined : response.headers[key], assertion.check)
        break
      }
      case 'body': {
        const { wildcard, values: selected } = valuesAtPath(response.body, assertion.path)
        const values =
          'match' in assertion
            ? selected.filter(value => isEqual(value, assertion.match))
            : selected
        if (assertion.whenPresent && (wildcard ? values.length === 0 : values[0] === undefined))
          return { name: assertion.name, passed: true, skipped: true }
        if (!wildcard) passed = checkValue(values[0], assertion.check)
        else if (assertion.check.exists === false)
          passed = values.every(value => value === undefined)
        else passed = values.some(value => checkValue(value, assertion.check))
        break
      }
      case 'json':
        passed = response.body !== undefined
        break
      case 'empty':
        passed = response.text.length === 0
        break
      case 'json-schema': {
        const validate = compileSchema(assertion.schema, assertion.unknownFormats)
        passed = response.body !== undefined && Boolean(validate(response.body))
        break
      }
    }
    return passed
      ? { name: assertion.name, passed }
      : { name: assertion.name, passed, error: 'Assertion failed' }
  } catch (error) {
    return { name: assertion.name, passed: false, error: (error as Error).message }
  }
}
