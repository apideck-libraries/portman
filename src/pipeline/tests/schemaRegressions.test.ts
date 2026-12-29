import { createSchemaValidator } from '../core/schemaValidator'
import { renderAssertion, renderScripts, newReport } from '../generators/shared/render'
import { enrichmentFixture } from '../../__tests__/testUtils/enrichmentFixtures'
import { BrunoOpenApiConverter } from '../input/openapi'
import { withAdditionalProperties } from '../../utils/jsonSchemaAdditionalProperties'
import Ajv from 'ajv'

it('validates escaped hyphens and retains checks around unknown formats', () => {
  const schema = {
    type: 'object',
    required: ['code', 'phone'],
    properties: {
      code: { type: 'string', pattern: '^\\d{3}\\-\\d{4}$' },
      phone: { type: 'string', format: 'phone' }
    }
  }
  const { ajv, normalized, ignoredFormats } = createSchemaValidator(schema)
  expect(ignoredFormats).toEqual(['phone'])
  const validate = ajv.compile(normalized)
  expect(validate({ code: '123-4567', phone: 'anything' })).toBe(true)
  expect(validate({ code: 'invalid', phone: 'anything' })).toBe(false)
  expect(createSchemaValidator(schema, ['phone']).ignoredFormats).toEqual([])
  const { collection, op } = enrichmentFixture()
  op.assertions.push({ type: 'json-schema', name: 'Schema', schema })
  expect(renderAssertion(op.assertions[0], 'postman')).toContain('validate')
  const report = newReport(collection)
  renderScripts(op, 'postman', { format: 'postman' }, report)
  expect(report.issues).toContainEqual(
    expect.objectContaining({
      severity: 'warning',
      capability: 'schema-format',
      message: expect.stringContaining('phone')
    })
  )
})

it('keeps free-form anyOf alternatives open in strict mode', () => {
  const schema = {
    anyOf: [
      { type: 'object', properties: { a: { type: 'string' } }, required: ['a'] },
      { type: 'object' }
    ]
  }
  const validate = new Ajv({ strict: false }).compile(withAdditionalProperties(schema, false))
  expect(validate({ z: 1 })).toBe(true)
  expect(validate({ a: 'ok' })).toBe(true)
})

it('generates a bounded example for recursive request schemas in Schema mode', () => {
  const document: any = {
    openapi: '3.0.3',
    info: { title: 'Recursive', version: '1' },
    servers: [{ url: 'https://example.com' }],
    components: {
      schemas: {
        Node: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            child: { $ref: '#/components/schemas/Node' }
          }
        }
      }
    },
    paths: {
      '/nodes': {
        post: {
          requestBody: {
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Node' } } }
          },
          responses: { '200': { description: 'OK' } }
        }
      }
    }
  }
  const collection = new BrunoOpenApiConverter({ exampleParametersResolution: 'Schema' }).convert(
    document
  )
  expect(collection.metadata.issues).toContainEqual(
    expect.objectContaining({
      capability: 'example-generation',
      message: expect.stringContaining('recursive')
    })
  )
  expect(Object.values(collection.operations)).toHaveLength(1)
})
