import { mapSchemaChildren } from './jsonSchemaKeywords'
import { embedRefDefinitions } from './embedRefDefinitions'
import { normalizeJsonSchema } from '../pipeline/utils/schema'

it('maps schema positions while leaving data and dependency name lists unchanged', () => {
  const child = { type: 'string' }
  const data = { $ref: '#/not-a-schema' }
  const schema = {
    properties: { example: child, 'x-field': child },
    patternProperties: { default: child },
    dependencies: { schema: child, names: ['id'] },
    items: [child, false],
    oneOf: [child, true],
    contentSchema: child,
    example: data,
    enum: [data],
    'x-extension': data
  }
  const mapped = mapSchemaChildren(schema, (value, keyword) => ({ ...(value as object), keyword }))
  expect(mapped).toEqual({
    properties: {
      example: { ...child, keyword: 'properties' },
      'x-field': { ...child, keyword: 'properties' }
    },
    patternProperties: { default: { ...child, keyword: 'patternProperties' } },
    dependencies: { schema: { ...child, keyword: 'dependencies' }, names: ['id'] },
    items: [{ ...child, keyword: 'items' }, false],
    oneOf: [{ ...child, keyword: 'oneOf' }, true],
    contentSchema: { ...child, keyword: 'contentSchema' },
    example: data,
    enum: [data],
    'x-extension': data
  })
})

it('normalizes and embeds schemas in the same keyword positions', () => {
  const schema = {
    dependencies: { example: { $ref: '#/components/schemas/Number' }, names: ['id'] },
    contentSchema: { type: 'number', minimum: 1, exclusiveMinimum: true },
    example: { $ref: '#/not-a-schema' }
  }
  const embedded = embedRefDefinitions(schema, {
    components: { schemas: { Number: { type: 'number' } } }
  })
  expect(embedded.resolved).toBe(true)
  expect(embedded.schema.allOf[0].dependencies.example.$ref).toBe('#/definitions/Number')
  expect(embedded.schema.allOf[0].example).toEqual(schema.example)
  expect(embedded.schema.definitions.Number).toEqual({ type: 'number' })
  expect(normalizeJsonSchema(schema)).toEqual({
    ...schema,
    contentSchema: { type: 'number', exclusiveMinimum: 1 }
  })
})
