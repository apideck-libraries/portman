// Remove response-only properties from request examples without changing the source schema.
function sanitizeRequestValue(value: any, schema: any, document: any, seen = new Set<any>()): any {
  if (!schema || typeof schema !== 'object' || value == null) return value
  if (schema.$ref?.startsWith('#/')) {
    if (seen.has(schema)) return value
    const target = schema.$ref
      .slice(2)
      .split('/')
      .reduce((v: any, p: string) => v?.[p.replace(/~1/g, '/').replace(/~0/g, '~')], document)
    return sanitizeRequestValue(value, target, document, new Set([...seen, schema]))
  }
  for (const part of schema.allOf || []) value = sanitizeRequestValue(value, part, document, seen)
  if (Array.isArray(value))
    return value.map(v => sanitizeRequestValue(v, schema.items, document, seen))
  if (typeof value !== 'object') return value
  const result = { ...value }
  for (const [key, property] of Object.entries(schema.properties || {}) as [string, any][]) {
    let resolved = property
    if (property?.$ref?.startsWith('#/')) {
      resolved = property.$ref
        .slice(2)
        .split('/')
        .reduce((v: any, p: string) => v?.[p.replace(/~1/g, '/').replace(/~0/g, '~')], document)
    }
    if (property?.readOnly || resolved?.readOnly) delete result[key]
    else if (key in result)
      result[key] = sanitizeRequestValue(result[key], property, document, seen)
  }
  return result
}

export function requestValue(value: unknown, schema: unknown, document: unknown): unknown {
  return sanitizeRequestValue(value, schema, document)
}
