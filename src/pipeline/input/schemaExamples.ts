import { resolveRef } from '../utils/openapiReferences'
import { pathOperations } from '../utils/openapiOperations'

// Generate schema-based values without depending on the Postman converter.
export function schemaExample(
  schemaInput: unknown,
  document: unknown,
  seen = new Set<object>(),
  excluded: 'readOnly' | 'writeOnly' = 'readOnly',
  warn: (message: string) => void = () => {}
): unknown {
  const schema = schemaInput as any
  if (!schema || typeof schema !== 'object') return '<string>'
  if (seen.has(schema) || seen.size > 100) {
    warn(
      'A recursive request schema was truncated. Provide an explicit example for a complete request.'
    )
    return schema.nullable || (Array.isArray(schema.type) && schema.type.includes('null'))
      ? null
      : undefined
  }
  if (schema.$ref) {
    if (!schema.$ref.startsWith('#/'))
      throw new Error('Resolve external schema reference first: ' + schema.$ref)
    seen.add(schema)
    const target = resolveRef<any>(document, schema.$ref)
    if (!target) throw new Error('Unresolved schema reference: ' + schema.$ref)
    try {
      return schemaExample(target, document, seen, excluded, warn)
    } finally {
      seen.delete(schema)
    }
  }
  if (schema.default !== undefined) return schema.default
  if (schema.enum?.length) return schema.enum[0]
  seen.add(schema)
  try {
    if (schema.allOf) {
      return Object.assign(
        {},
        ...schema.allOf.map((part: any) => schemaExample(part, document, seen, excluded, warn))
      )
    }
    if (schema.oneOf?.length || schema.anyOf?.length) {
      return schemaExample((schema.oneOf || schema.anyOf)[0], document, seen, excluded, warn)
    }
    const type = Array.isArray(schema.type)
      ? schema.type.find((t: string) => t !== 'null')
      : schema.type
    if (type === 'object' || schema.properties) {
      return Object.fromEntries(
        Object.entries(schema.properties || {})
          .filter(([, child]: [string, any]) => !child?.[excluded])
          .map(([key, child]) => [key, schemaExample(child, document, seen, excluded, warn)])
          .filter(([, value]) => value !== undefined)
      )
    }
    if (type === 'array') {
      const count = Math.min(schema.maxItems ?? Infinity, Math.max(schema.minItems ?? 0, 2))
      if (count > 1000) throw new Error('Schema example array exceeds 1000 items')
      return Array.from({ length: count }, () =>
        schemaExample(schema.items, document, seen, excluded, warn)
      ).filter(value => value !== undefined)
    }
    if (type === 'null') return null
    const formats: Record<string, string> = { 'date-time': 'dateTime' }
    return '<' + (schema.format ? formats[schema.format] || schema.format : type || 'string') + '>'
  } finally {
    seen.delete(schema)
  }
}

export function useSchemaExamples(input: unknown): string[] {
  const document = input as any
  const warnings = new Set<string>()
  const warn = (message: string) => warnings.add(message)
  const example = (schema: unknown) => schemaExample(schema, document, new Set(), 'readOnly', warn)
  for (const pathItem of Object.values(document.paths || {}) as any[]) {
    if (!pathItem) continue
    const applyParameter = (parameter: any) => {
      if (!parameter || parameter.$ref) return
      const schema = parameter.schema || parameter
      if (!schema.type && !schema.properties && !schema.$ref) return
      parameter.example = example(schema)
      delete parameter.examples
      delete parameter['x-example']
    }
    for (const parameter of pathItem.parameters || []) applyParameter(parameter)
    for (const { operation } of pathOperations(pathItem)) {
      for (const parameter of operation.parameters || []) {
        if (parameter.in === 'body' && parameter.schema) {
          parameter['x-example'] = example(parameter.schema)
        } else applyParameter(parameter)
      }
      for (const media of Object.values(operation.requestBody?.content || {}) as any[]) {
        if (!media?.schema) continue
        const value = example(media.schema)
        if (value !== undefined) media.example = value
        delete media.examples
      }
    }
  }
  return [...warnings]
}

// Match the legacy converter's two-item default for schema-generated arrays.
// Explicit examples and array bounds take precedence.
export function expandGeneratedArrays(
  value: unknown,
  schemaInput: unknown,
  document: unknown
): unknown {
  const visit = (value: any, schema: any, depth: number): any => {
    if (!schema || typeof schema !== 'object' || value == null || depth > 100) return value
    if (schema.$ref?.startsWith('#/')) {
      const target = resolveRef<any>(document, schema.$ref)
      return visit(value, target, depth + 1)
    }
    if (
      schema.example !== undefined ||
      schema.examples !== undefined ||
      schema.default !== undefined
    )
      return value
    if (Array.isArray(value)) {
      const result = value.map(item => visit(item, schema.items, depth + 1))
      const target = Math.min(schema.maxItems ?? Infinity, Math.max(schema.minItems ?? 0, 2))
      if (target > 1000) throw new Error('Schema example array exceeds 1000 items')
      if (result.length && !schema.uniqueItems) {
        while (result.length < target) result.push(JSON.parse(JSON.stringify(result[0])))
      }
      return result
    }
    if (typeof value !== 'object') return value
    const result = { ...value }
    for (const [key, child] of Object.entries(schema.properties || {}))
      if (key in result) result[key] = visit(result[key], child, depth + 1)
    for (const part of schema.allOf || []) Object.assign(result, visit(result, part, depth + 1))
    return result
  }
  return visit(value, schemaInput, 0)
}
