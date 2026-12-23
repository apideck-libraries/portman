// Remove properties of the opposite direction from examples without changing the source schema.
function sanitizeValue(
  value: any,
  schema: any,
  document: any,
  excluded: 'readOnly' | 'writeOnly',
  seen = new Set<any>()
): any {
  if (!schema || typeof schema !== 'object' || value == null) return value
  if (schema.$ref?.startsWith('#/')) {
    if (seen.has(schema)) return value
    const target = schema.$ref
      .slice(2)
      .split('/')
      .reduce((v: any, p: string) => v?.[p.replace(/~1/g, '/').replace(/~0/g, '~')], document)
    return sanitizeValue(value, target, document, excluded, new Set([...seen, schema]))
  }
  for (const part of schema.allOf || [])
    value = sanitizeValue(value, part, document, excluded, seen)
  if (Array.isArray(value))
    return value.map(v => sanitizeValue(v, schema.items, document, excluded, seen))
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
    if (property?.[excluded] || resolved?.[excluded]) delete result[key]
    else if (key in result)
      result[key] = sanitizeValue(result[key], property, document, excluded, seen)
  }
  return result
}

export function requestValue(value: unknown, schema: unknown, document: unknown): unknown {
  return sanitizeValue(value, schema, document, 'readOnly')
}

export function responseValue(value: unknown, schema: unknown, document: unknown): unknown {
  return sanitizeValue(value, schema, document, 'writeOnly')
}

// Generated examples follow the legacy convention of listing required fields first.
// Explicit examples retain the author's order.
export function orderRequiredFirst(
  value: unknown,
  schemaInput: unknown,
  document: unknown,
  depth = 0
): unknown {
  const schema = schemaInput as any
  if (!schema || depth > 100 || value == null) return value
  if (schema.$ref?.startsWith('#/')) {
    const target = schema.$ref
      .slice(2)
      .split('/')
      .reduce((v: any, part: string) => v?.[part.replace(/~1/g, '/').replace(/~0/g, '~')], document)
    return orderRequiredFirst(value, target, document, depth + 1)
  }
  if (Array.isArray(value))
    return value.map(v => orderRequiredFirst(v, schema.items, document, depth + 1))
  if (typeof value !== 'object') return value
  const obj = value as Record<string, unknown>
  const required = new Set<string>(schema.required || [])
  const keys = [
    ...Array.from(required).filter(k => Object.prototype.hasOwnProperty.call(obj, k)),
    ...Object.keys(obj).filter(k => !required.has(k))
  ]
  return Object.fromEntries(
    keys.map(key => [
      key,
      orderRequiredFirst(obj[key], schema.properties?.[key], document, depth + 1)
    ])
  )
}
