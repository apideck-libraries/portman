import { fullFormats, FormatName } from 'ajv-formats/dist/formats'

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

// Generate a minimal candidate for common anchored character-class patterns.
function simplePattern(pattern: string): string | undefined {
  const source = pattern.replace(/^\^/, '').replace(/\$$/, '')
  let result = ''
  for (let i = 0; i < source.length; i++) {
    let token = source[i]
    if (token === '[') {
      const end = source.indexOf(']', i + 1)
      if (end < 0 || source[i + 1] === '^') return undefined
      let match: string | undefined
      try {
        const characterClass = new RegExp('^' + source.slice(i, end + 1) + '$')
        match = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-').find(
          character => characterClass.test(character)
        )
      } catch {
        return undefined
      }
      if (!match) return undefined
      token = match
      i = end
    } else if (token === '\\') {
      const escaped = source[++i]
      if (!escaped) return undefined
      token = escaped === 'd' ? '0' : escaped === 'w' ? 'a' : escaped
    } else if ('()|.^$'.includes(token)) return undefined
    let count = 1
    const quantifier = /^(?:\{(\d+)(?:,\d*)?\}|([+*?]))/.exec(source.slice(i + 1))
    if (quantifier) {
      count = quantifier[1] !== undefined ? Number(quantifier[1]) : quantifier[2] === '+' ? 1 : 0
      if (count > 4096) return undefined
      i += quantifier[0].length
    }
    result += token.repeat(count)
  }
  return result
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
  const min = Math.max(0, Math.min(schema.minLength ?? 0, 4096))
  const max = Math.max(0, Math.min(schema.maxLength ?? 4096, 4096))
  const preferred = formats[schema.format] || 'string'
  const candidates = [
    preferred,
    ...(schema.pattern ? [simplePattern(schema.pattern)] : []),
    'value',
    'abc',
    'ABC',
    '123',
    'a',
    'A',
    '0',
    ''
  ].filter((value): value is string => value !== undefined)
  let pattern: RegExp | undefined
  try {
    if (schema.pattern) pattern = new RegExp(schema.pattern)
  } catch {
    return undefined
  }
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
    if (padded.length >= min && (!pattern || pattern.test(padded)) && validFormat) return padded
  }
  // Leave unsupported patterns to the converter instead of inventing a matching example.
  return undefined
}

export function addDeterministicExamples(input: unknown): string[] {
  const document = input as any
  const seen = new Set<object>()
  const warnings: string[] = []
  const resolve = (ref: string): any =>
    ref.startsWith('#/')
      ? ref
          .slice(2)
          .split('/')
          .reduce(
            (v: any, part: string) => v?.[part.replace(/~1/g, '/').replace(/~0/g, '~')],
            document
          )
      : undefined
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
        'Could not generate a deterministic example for ' +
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
    for (const method of ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']) {
      const op = path?.[method]
      if (!op) continue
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
