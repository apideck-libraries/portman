import { checkResponseJsonSchema } from './checkResponseJsonSchema'
import { enrichmentFixture } from '../../../../__tests__/testUtils/enrichmentFixtures'
import Ajv from 'ajv'
import type { OpenApiDocument } from '../../model'

it('creates the enabled checkResponseJsonSchema assertion', () => {
  const { op } = enrichmentFixture()
  checkResponseJsonSchema(op, { schemaValidation: { enabled: true } }, { type: 'object' })
  expect(op.assertions).toEqual([
    { type: 'json-schema', name: 'Schema is valid', schema: { type: 'object' } }
  ])
  expect(op.hasContractTests).toBe(true)
})

it('preserves free-form objects, maps and allOf members in strict mode', () => {
  const { op } = enrichmentFixture()
  const schema = {
    allOf: [
      { type: 'object', properties: { id: { type: 'string' } } },
      {
        type: 'object',
        properties: {
          name: { type: 'string' },
          free: { type: 'object' },
          labels: { type: 'object', additionalProperties: { type: 'string' } },
          owner: { type: 'object', properties: { id: { type: 'string' } } }
        }
      }
    ]
  }
  checkResponseJsonSchema(
    op,
    { schemaValidation: { enabled: true, additionalProperties: false } },
    schema
  )
  const assertion = op.assertions[0]
  if (assertion.type !== 'json-schema') throw new Error('Expected schema assertion')
  const validate = new Ajv({ strict: false }).compile(assertion.schema as object)
  expect(validate({ id: 'a', name: 'b', free: { arbitrary: 1 }, labels: { env: 'prod' } })).toBe(
    true
  )
  expect(validate({ id: 'a', name: 'b', labels: { env: 1 } })).toBe(false)
  expect(validate({ id: 'a', name: 'b', owner: { id: 'a', extra: 1 } })).toBe(false)
})

it('generates strict checks for composed recursive responses', () => {
  const { op } = enrichmentFixture()
  const document = {
    components: {
      schemas: {
        Node: {
          type: 'object',
          properties: { id: { type: 'string' }, child: { $ref: '#/components/schemas/Node' } }
        }
      }
    }
  } as unknown as OpenApiDocument
  checkResponseJsonSchema(
    op,
    { schemaValidation: { enabled: true, additionalProperties: false } },
    {
      allOf: [
        { $ref: '#/components/schemas/Node' },
        { type: 'object', properties: { label: { type: 'string' } } }
      ]
    },
    document
  )
  const assertion = op.assertions[0]
  if (assertion.type !== 'json-schema') throw new Error('Expected schema assertion')
  const validate = new Ajv({ strict: false }).compile(assertion.schema as object)
  expect(validate({ id: 'a', label: 'root', child: { id: 'b' } })).toBe(true)
  expect(validate({ id: 'a', extra: 1 })).toBe(false)
  expect(validate({ id: 'a', child: { id: 'b', extra: 1 } })).toBe(false)
})

it('includes the operation in strict schema warnings', () => {
  const { op } = enrichmentFixture()
  op.source = { method: 'get', path: '/companies' }
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    checkResponseJsonSchema(
      op,
      { schemaValidation: { enabled: true, additionalProperties: false } },
      {
        allOf: [
          { properties: { data: { properties: { id: { type: 'string' } } } } },
          { properties: { data: { properties: { name: { type: 'string' } } } } }
        ]
      }
    )
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[GET /companies]'))
  } finally {
    warn.mockRestore()
  }
})
