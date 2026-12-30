// Schema-valued keywords are distinct from data such as examples, enum values
// and vendor extensions. Map keys are arbitrary property names.
export const schemaMapKeywords: ReadonlySet<string> = new Set([
  'properties',
  'patternProperties',
  'definitions',
  '$defs',
  'dependentSchemas'
])

export const schemaArrayKeywords: ReadonlySet<string> = new Set([
  'allOf',
  'anyOf',
  'oneOf',
  'prefixItems'
])

export const schemaValueKeywords: ReadonlySet<string> = new Set([
  'items',
  'additionalProperties',
  'additionalItems',
  'contains',
  'not',
  'if',
  'then',
  'else',
  'propertyNames',
  'unevaluatedProperties',
  'unevaluatedItems',
  'contentSchema'
])

// Older drafts allow dependencies to contain either schemas or lists of names.
const isSchemaObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

export function mapSchemaChildren(
  schema: Record<string, unknown>,
  map: (child: unknown, keyword: string, name?: string) => unknown
): Record<string, unknown> {
  const result = { ...schema }
  for (const [key, value] of Object.entries(schema)) {
    if ((schemaMapKeywords.has(key) || key === 'dependencies') && isSchemaObject(value)) {
      result[key] = Object.fromEntries(
        Object.entries(value).map(([name, child]) => [
          name,
          isSchemaObject(child) ? map(child, key, name) : child
        ])
      )
    } else if ((schemaArrayKeywords.has(key) || key === 'items') && Array.isArray(value)) {
      result[key] = value.map(child => (isSchemaObject(child) ? map(child, key) : child))
    } else if (schemaValueKeywords.has(key) && isSchemaObject(value)) {
      result[key] = map(value, key)
    }
  }
  return result
}
