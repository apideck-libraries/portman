import { mapSchemaChildren } from '../../utils/jsonSchemaKeywords'

export function normalizeJsonSchema(value: unknown): unknown {
  return normalizeSchema(value)
}

function normalizeSchema(value: any): any {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const schema = { ...value }
  // OpenAPI 3.0 nullable only modifies an explicitly declared type.
  // Ajv rejects the keyword without type, while the schema remains
  // unconstrained with respect to null when no type is specified.
  if ('nullable' in schema && schema.type === undefined) delete schema.nullable
  for (const [exclusive, inclusive] of [
    ['exclusiveMinimum', 'minimum'],
    ['exclusiveMaximum', 'maximum']
  ]) {
    if (typeof schema[exclusive] === 'boolean') {
      if (schema[exclusive]) {
        if (typeof schema[inclusive] !== 'number')
          throw new Error(exclusive + ' requires ' + inclusive)
        schema[exclusive] = schema[inclusive]
        delete schema[inclusive]
      } else delete schema[exclusive]
    }
  }
  return mapSchemaChildren(schema, child => normalizeSchema(child))
}
