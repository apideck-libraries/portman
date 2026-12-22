// Generate schema-based request values without depending on the Postman converter.
export function schemaExample(
  schemaInput: unknown,
  document: unknown,
  seen = new Set<object>()
): unknown {
  const schema = schemaInput as any
  if (!schema || typeof schema !== 'object') return '<string>'
  if (seen.has(schema)) throw new Error('Cannot generate an example for a circular request schema')
  if (schema.$ref) {
    if (!schema.$ref.startsWith('#/'))
      throw new Error('Resolve external schema reference first: ' + schema.$ref)
    seen.add(schema)
    const target = schema.$ref
      .slice(2)
      .split('/')
      .reduce(
        (value: any, part: string) => value?.[part.replace(/~1/g, '/').replace(/~0/g, '~')],
        document
      )
    if (!target) throw new Error('Unresolved schema reference: ' + schema.$ref)
    try {
      return schemaExample(target, document, seen)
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
        ...schema.allOf.map((part: any) => schemaExample(part, document, seen))
      )
    }
    if (schema.oneOf?.length || schema.anyOf?.length) {
      return schemaExample((schema.oneOf || schema.anyOf)[0], document, seen)
    }
    const type = Array.isArray(schema.type)
      ? schema.type.find((t: string) => t !== 'null')
      : schema.type
    if (type === 'object' || schema.properties) {
      return Object.fromEntries(
        Object.entries(schema.properties || {})
          .filter(([, child]: [string, any]) => !child?.readOnly)
          .map(([key, child]) => [key, schemaExample(child, document, seen)])
      )
    }
    if (type === 'array') {
      const count = Math.min(schema.maxItems ?? Infinity, Math.max(schema.minItems ?? 0, 2))
      if (count > 1000) throw new Error('Schema example array exceeds 1000 items')
      return Array.from({ length: count }, () => schemaExample(schema.items, document, seen))
    }
    if (type === 'null') return null
    const formats: Record<string, string> = { 'date-time': 'dateTime' }
    return '<' + (schema.format ? formats[schema.format] || schema.format : type || 'string') + '>'
  } finally {
    seen.delete(schema)
  }
}

export function useSchemaExamples(input: unknown): void {
  const document = input as any
  for (const pathItem of Object.values(document.paths || {}) as any[]) {
    if (!pathItem) continue
    const applyParameter = (parameter: any) => {
      if (!parameter || parameter.$ref) return
      const schema = parameter.schema || parameter
      if (!schema.type && !schema.properties && !schema.$ref) return
      parameter.example = schemaExample(schema, document)
      delete parameter.examples
      delete parameter['x-example']
    }
    for (const parameter of pathItem.parameters || []) applyParameter(parameter)
    for (const method of ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']) {
      const operation = pathItem[method]
      if (!operation) continue
      for (const parameter of operation.parameters || []) {
        if (parameter.in === 'body' && parameter.schema) {
          parameter['x-example'] = schemaExample(parameter.schema, document)
        } else applyParameter(parameter)
      }
      for (const media of Object.values(operation.requestBody?.content || {}) as any[]) {
        if (!media?.schema) continue
        media.example = schemaExample(media.schema, document)
        delete media.examples
      }
    }
  }
}
