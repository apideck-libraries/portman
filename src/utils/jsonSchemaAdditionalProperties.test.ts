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
