import { resolveRef } from '../utils/openapiReferences'
import { pathOperations } from '../utils/openapiOperations'
import { fullFormats, FormatName } from 'ajv-formats/dist/formats'
import {
  generateSafePattern,
  matchesSafePattern,
  MAX_EXAMPLE_LENGTH,
  parseSafePattern
} from './safePattern'

// Populate missing primitive examples in the converter's private input copy.
const formats: Record<string, string> = {
  email: 'user@example.com',
  uuid: '00000000-0000-4000-8000-000000000001',
  date: '2024-01-01',
  'date-time': '2024-01-01T00:00:00Z',
  time: '00:00:00Z',
  uri: 'https://example.com',
  url: 'https://example.com',
  hostname: 'example.com',
  ipv4: '192.0.2.1',
  ipv6: '2001:db8::1',
  byte: 'c3RyaW5n'
}

function primitive(schema: any): unknown {
  const type = Array.isArray(schema.type)
    ? schema.type.find((t: string) => t !== 'null')
    : schema.type
  if (type === 'boolean') return true
  if (type === 'null') return null
  if (type === 'integer' || type === 'number') {
    const lower =
      typeof schema.exclusiveMinimum === 'number' ? schema.exclusiveMinimum : schema.minimum
    const upper =
      typeof schema.exclusiveMaximum === 'number' ? schema.exclusiveMaximum : schema.maximum
    const exclusiveLower =
      typeof schema.exclusiveMinimum === 'number' || schema.exclusiveMinimum === true
    const exclusiveUpper =
      typeof schema.exclusiveMaximum === 'number' || schema.exclusiveMaximum === true
    if (type === 'number' && !(schema.multipleOf > 0)) {
      let value = lower !== undefined ? lower : 1
      if (lower !== undefined && (value < lower || (exclusiveLower && value === lower)))
        value = exclusiveLower
          ? upper !== undefined
            ? (lower + upper) / 2
            : lower + Math.max(0.1, Math.abs(lower) * Number.EPSILON * 2)
          : lower
      if (upper !== undefined && (value > upper || (exclusiveUpper && value === upper)))
        value = exclusiveUpper
          ? lower !== undefined
            ? (lower + upper) / 2
            : upper - Math.max(0.1, Math.abs(upper) * Number.EPSILON * 2)
          : upper
      if (
        (lower !== undefined && (value < lower || (exclusiveLower && value <= lower))) ||
        (upper !== undefined && (value > upper || (exclusiveUpper && value >= upper)))
      )
        return undefined
      return value
    }
    let step = schema.multipleOf > 0 ? schema.multipleOf : 1
    if (type === 'integer' && !Number.isInteger(step)) {
      const original = step
      for (let n = 2; n <= 10000; n++) {
        if (Math.abs(original * n - Math.round(original * n)) < 1e-10) {
          step = Math.round(original * n)
          break
        }
      }
    }
    let value = lower !== undefined ? Math.ceil(lower / step) * step : step
    if (exclusiveLower && value <= lower) value += step
    if (upper !== undefined && (value > upper || (exclusiveUpper && value >= upper))) {
      value = Math.floor(upper / step) * step
      if (exclusiveUpper && value >= upper) value -= step
    }
    value = Number(value.toPrecision(14))
    if (
      !Number.isFinite(value) ||
      (type === 'integer' && !Number.isInteger(value)) ||
      (lower !== undefined && (value < lower || (exclusiveLower && value <= lower))) ||
      (upper !== undefined && (value > upper || (exclusiveUpper && value >= upper)))
    )
      return undefined
    return value
  }
  if (type !== 'string' && !schema.format && type !== undefined) return undefined
  if (type === undefined && !schema.format && !schema.pattern) return undefined
  const min = schema.minLength ?? 0
  const max = Math.min(schema.maxLength ?? MAX_EXAMPLE_LENGTH, MAX_EXAMPLE_LENGTH)
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < min) return undefined
  const pattern = schema.pattern ? parseSafePattern(schema.pattern) : undefined
  if (schema.pattern && !pattern) return undefined
  const preferred = formats[schema.format] || 'string'
  const generated = pattern ? generateSafePattern(pattern, min, max) : undefined
  const candidates = [
    ...(!schema.format ? [generated] : []),
    preferred,
    ...(schema.format ? [generated] : []),
    'value',
    'abc',
    'ABC',
    '123',
    'a',
    'A',
    '0',
    ''
  ].filter((value): value is string => value !== undefined)
  for (const candidate of candidates) {
    const padded = candidate.padEnd(min, candidate[0] || 'a').slice(0, max)
    const format = fullFormats[schema.format as FormatName]
    const validator =
      format && typeof format === 'object' && !(format instanceof RegExp) ? format.validate : format
    const validFormat =
      !validator ||
      validator === true ||
      (typeof validator === 'function'
        ? (validator as (value: string) => boolean)(padded)
        : validator instanceof RegExp
          ? validator.test(padded)
          : true)
    if (padded.length >= min && (!pattern || matchesSafePattern(pattern, padded)) && validFormat)
      return padded
  }
  // Leave unsupported patterns to the converter and report the missing example.
  return undefined
}

export function addDeterministicExamples(input: unknown): string[] {
  const document = input as any
  const seen = new Set<object>()
  const warnings: string[] = []
  const resolve = (ref: string): any =>
    ref.startsWith('#/') ? resolveRef<any>(document, ref) : undefined
  const visit = (schema: any): void => {
    if (!schema || typeof schema !== 'object' || seen.has(schema)) return
    seen.add(schema)
    if (schema.$ref) {
      visit(resolve(schema.$ref))
      return
    }
    if (schema.example !== undefined || schema.examples !== undefined) return
    if (schema.default !== undefined) {
      schema.example = schema.default
      return
    }
    if (schema.const !== undefined || schema.enum?.length) {
      schema.example = schema.const !== undefined ? schema.const : schema.enum[0]
      return
    }
    if (schema.properties) {
      for (const child of Object.values(schema.properties) as any[])
        if (!child?.readOnly) visit(child)
    }
    for (const key of ['allOf', 'oneOf', 'anyOf']) for (const part of schema[key] || []) visit(part)
    if (schema.items) visit(schema.items)
    if (schema.properties || schema.items || schema.allOf || schema.oneOf || schema.anyOf) return
    if (!schema.type && !schema.format && !schema.pattern) return
    if (schema.type === 'object' || schema.type === 'array') return
    const value = primitive(schema)
    if (value !== undefined) schema.example = value
    else
      warnings.push(
        (schema.pattern
          ? 'Unsupported or unsatisfied pattern for '
          : 'Could not generate a deterministic example for ') +
          (schema.title || schema.type || 'schema') +
          '; provide an explicit example'
      )
  }
  const parameter = (p: any): void => {
    if (!p) return
    if (p.$ref) {
      parameter(resolve(p.$ref))
      return
    }
    if (p.example !== undefined || p.examples !== undefined || p['x-example'] !== undefined) return
    visit(p.schema || p)
  }
  for (const path of Object.values(document.paths || {}) as any[]) {
    for (const p of path?.parameters || []) parameter(p)
    for (const { operation: op } of pathOperations(path)) {
      for (const p of op.parameters || []) parameter(p)
      let body = op.requestBody
      if (body?.$ref) body = resolve(body.$ref)
      for (const media of Object.values(body?.content || {}) as any[])
        if (media && media.example === undefined && media.examples === undefined)
          visit(media.schema)
    }
  }
  return warnings
}
