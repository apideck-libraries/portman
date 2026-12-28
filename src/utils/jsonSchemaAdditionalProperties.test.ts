import Ajv from 'ajv'
import { embedRefDefinitions } from './embedRefDefinitions'
import { withAdditionalProperties } from './jsonSchemaAdditionalProperties'

const document = {
  components: {
    schemas: {
      Node: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          child: { $ref: '#/components/schemas/Node' }
        }
      }
    }
  }
}

function validator(schema: object) {
  const embedded = embedRefDefinitions(schema, document)
  expect(embedded.resolved).toBe(true)
  return new Ajv({ strict: false }).compile(withAdditionalProperties(embedded.schema, false))
}

it('validates composed recursive properties and rejects undeclared fields at every depth', () => {
  const validate = validator({
    allOf: [
      { $ref: '#/components/schemas/Node' },
      { type: 'object', properties: { label: { type: 'string' } } }
    ]
  })
  expect(validate({ id: 'a', label: 'root', child: { id: 'b' } })).toBe(true)
  expect(validate({ id: 'a', label: 'root', extra: 1 })).toBe(false)
  expect(validate({ id: 'a', child: { id: 'b', extra: 1 } })).toBe(false)
  expect(validate({ id: 1, label: 'root' })).toBe(false)
})

it('closes the root wrapper for a recursive reference', () => {
  const validate = validator({ $ref: '#/components/schemas/Node' })
  expect(validate({ id: 'a', child: { id: 'b' } })).toBe(true)
  expect(validate({ id: 'a', extra: 1 })).toBe(false)
  expect(validate({ id: 'a', child: { id: 'b', extra: 1 } })).toBe(false)
})

it.each(['oneOf', 'anyOf'])('leaves %s compositions open while closing nested objects', keyword => {
  const validate = validator({
    type: 'object',
    properties: {
      id: { type: 'string' },
      nested: { type: 'object', properties: { x: { type: 'string' } } }
    },
    [keyword]: [
      { required: ['a'], properties: { a: { type: 'string' } } },
      { required: ['b'], properties: { b: { type: 'number' } } }
    ]
  })
  expect(validate({ id: 'id', a: 'a' })).toBe(true)
  expect(validate({ id: 'id', b: 2 })).toBe(true)
  expect(validate({ id: 'id', a: 2 })).toBe(false)
  expect(validate({ id: 'id', a: 'a', nested: { x: 'x', extra: 1 } })).toBe(false)
})

it('preserves conditional fields across referenced allOf members', () => {
  const validate = validator({
    allOf: [
      { $ref: '#/components/schemas/Node' },
      {
        if: { properties: { id: { const: 'a' } } },
        then: { required: ['a'], properties: { a: { type: 'string' } } },
        else: { required: ['b'], properties: { b: { type: 'number' } } }
      }
    ]
  })
  expect(validate({ id: 'a', a: 'value' })).toBe(true)
  expect(validate({ id: 'b', b: 2 })).toBe(true)
  expect(validate({ id: 'a', a: 2 })).toBe(false)
  expect(validate({ id: 'a', a: 'value', child: { id: 'b', extra: 1 } })).toBe(false)
})

it('keeps referenced alternatives open at the current scope', () => {
  const validate = validator({
    type: 'object',
    properties: { label: { type: 'string' } },
    anyOf: [{ $ref: '#/components/schemas/Node' }]
  })
  expect(validate({ label: 'root', id: 'a', child: { id: 'b' } })).toBe(true)
  expect(validate({ label: 'root', id: 'a', child: { id: 'b', extra: 1 } })).toBe(false)
  expect(validate({ label: 'root', id: 1 })).toBe(false)
})
