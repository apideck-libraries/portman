export function normalizeJsonSchema(value: unknown): unknown {
  return normalizeSchema(value)
}

function normalizeSchema(value: any): any {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const schema = { ...value }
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
  for (const key of [
    'properties',
    'patternProperties',
    'definitions',
    '$defs',
    'dependentSchemas'
  ]) {
    if (schema[key] && typeof schema[key] === 'object') {
      schema[key] = Object.fromEntries(
        Object.entries(schema[key]).map(([name, child]) => [name, normalizeSchema(child)])
      )
    }
  }
  for (const key of [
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
    'unevaluatedItems'
  ]) {
    if (Array.isArray(schema[key])) schema[key] = schema[key].map(normalizeSchema)
    else if (schema[key] && typeof schema[key] === 'object')
      schema[key] = normalizeSchema(schema[key])
  }
  for (const key of ['allOf', 'anyOf', 'oneOf', 'prefixItems']) {
    if (Array.isArray(schema[key])) schema[key] = schema[key].map(normalizeSchema)
  }
  return schema
}
