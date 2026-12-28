import Ajv from 'ajv'
import Ajv2020 from 'ajv/dist/2020'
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

it.each(['oneOf', 'anyOf'])('allows declared %s fields and rejects unknown fields', keyword => {
  const validate = validator({
    type: 'object',
    properties: { id: { type: 'string' }, kind: { type: 'string' } },
    [keyword]: [
      { properties: { kind: { const: 'x' }, a: { type: 'string' } }, required: ['kind', 'a'] },
      { properties: { kind: { const: 'y' }, b: { type: 'number' } }, required: ['kind', 'b'] }
    ]
  })
  expect(validate({ id: '1', kind: 'x', a: 'value' })).toBe(true)
  expect(validate({ id: '1', kind: 'y', b: 2 })).toBe(true)
  expect(validate({ id: '1', kind: 'x', a: 'value', extra: 1 })).toBe(false)
  expect(validate({ id: '1', kind: 'x', a: 2 })).toBe(false)
})

it('preserves the meaning of if and not predicates, including referenced nested schemas', () => {
  const schema = {
    type: 'object',
    properties: { id: { type: 'string' }, data: { $ref: '#/components/schemas/Node' } },
    if: { properties: { data: { $ref: '#/components/schemas/Node' } }, required: ['data'] },
    then: { required: ['id'] },
    not: {
      properties: { data: { properties: { id: { const: 'forbidden' } }, required: ['id'] } },
      required: ['data']
    }
  }
  const embedded = embedRefDefinitions(schema, document)
  const validate = new Ajv({ strict: false }).compile(
    withAdditionalProperties(embedded.schema, false)
  )
  expect(validate({ id: 'ok', data: { id: 'safe' } })).toBe(true)
  expect(validate({ data: { id: 'safe' } })).toBe(false)
  expect(validate({ id: 'ok', data: { id: 'forbidden' } })).toBe(false)
  expect(validate({ id: 'ok', data: { id: 'safe', extra: 1 } })).toBe(false)
})

it('does not strengthen predicates under not or if', () => {
  const validate = validator({
    type: 'object',
    properties: { data: { type: 'object' }, id: { type: 'string' } },
    if: { properties: { data: { $ref: '#/components/schemas/Node' } }, required: ['data'] },
    then: { required: ['id'] },
    not: {
      properties: { data: { properties: { flag: { const: true } }, required: ['flag'] } },
      required: ['data']
    }
  })
  expect(validate({ data: { id: 'a', extra: 1 } })).toBe(false)
  expect(validate({ id: 'x', data: { id: 'a', extra: 1 } })).toBe(true)
  expect(validate({ id: 'x', data: { flag: true, extra: 1 } })).toBe(false)
})

it('preserves shared nested objects extended by conditional branches', () => {
  const validate = validator({
    type: 'object',
    properties: {
      kind: { type: 'string' },
      data: { type: 'object', properties: { id: { type: 'string' } } }
    },
    if: { properties: { kind: { const: 'x' } }, required: ['kind'] },
    then: { properties: { data: { properties: { a: { type: 'number' } }, required: ['a'] } } }
  })
  expect(validate({ kind: 'x', data: { id: 'id', a: 1 } })).toBe(true)
  expect(validate({ kind: 'x', data: { id: 'id', a: 'bad' } })).toBe(false)
})

it('collects dependent schema fields without closing the dependency itself', () => {
  const schema = {
    type: 'object',
    properties: { id: { type: 'string' }, trigger: { type: 'boolean' } },
    dependentSchemas: {
      trigger: { properties: { detail: { type: 'string' } }, required: ['detail'] }
    }
  }
  const validate = new Ajv2020({ strict: false }).compile(withAdditionalProperties(schema, false))
  expect(validate({ id: 'a', trigger: true, detail: 'ok' })).toBe(true)
  expect(validate({ id: 'a', trigger: true })).toBe(false)
  expect(validate({ id: 'a', trigger: true, detail: 'ok', extra: 1 })).toBe(false)
})

it('keeps required-only schemas free-form', () => {
  const validate = validator({ type: 'object', required: ['id'] })
  expect(validate({ id: 'a', other: 1 })).toBe(true)
})

it('does not close a free-form object just because a predicate has properties', () => {
  const validate = validator({
    type: 'object',
    if: { properties: { kind: { const: 'x' } }, required: ['kind'] },
    then: { required: ['id'] }
  })
  expect(validate({ kind: 'x', id: 'a', other: 1 })).toBe(true)
  expect(validate({ kind: 'x' })).toBe(false)
})

it.each(['oneOf', 'anyOf'])(
  'rejects fields belonging only to another standalone %s variant',
  keyword => {
    const validate = validator({
      [keyword]: [
        {
          type: 'object',
          properties: { kind: { const: 'a' }, a: { type: 'string' } },
          required: ['kind', 'a']
        },
        {
          type: 'object',
          properties: { kind: { const: 'b' }, b: { type: 'number' } },
          required: ['kind', 'b']
        }
      ]
    })
    expect(validate({ kind: 'a', a: 'ok' })).toBe(true)
    expect(validate({ kind: 'b', b: 2 })).toBe(true)
    expect(validate({ kind: 'a', a: 'ok', b: 2 })).toBe(false)
  }
)

it.each(['oneOf', 'anyOf'])(
  'closes nested objects independently in standalone %s variants',
  keyword => {
    const validate = validator({
      [keyword]: [
        {
          properties: {
            kind: { const: 'a' },
            data: { type: 'object', properties: { a: { type: 'string' } } }
          },
          required: ['kind', 'data']
        },
        {
          properties: {
            kind: { const: 'b' },
            data: { type: 'object', properties: { b: { type: 'number' } } }
          },
          required: ['kind', 'data']
        }
      ]
    })
    expect(validate({ kind: 'a', data: { a: 'ok' } })).toBe(true)
    expect(validate({ kind: 'b', data: { b: 2 } })).toBe(true)
    expect(validate({ kind: 'a', data: { a: 'ok', extra: 1 } })).toBe(false)
    expect(validate({ kind: 'a', data: { a: 'ok', b: 2 } })).toBe(false)
  }
)

it('closes referenced standalone variants through the embedded root wrapper', () => {
  const doc = {
    components: {
      schemas: {
        A: {
          properties: { kind: { const: 'a' }, data: { properties: { a: { type: 'string' } } } },
          required: ['kind', 'data']
        },
        B: {
          properties: { kind: { const: 'b' }, data: { properties: { b: { type: 'number' } } } },
          required: ['kind', 'data']
        }
      }
    }
  }
  const embedded = embedRefDefinitions(
    {
      oneOf: [{ $ref: '#/components/schemas/A' }, { $ref: '#/components/schemas/B' }]
    },
    doc
  )
  const validate = new Ajv({ strict: false }).compile(
    withAdditionalProperties(embedded.schema, false)
  )
  expect(validate({ kind: 'a', data: { a: 'ok' } })).toBe(true)
  expect(validate({ kind: 'b', data: { b: 2 } })).toBe(true)
  expect(validate({ kind: 'a', data: { a: 'ok', b: 2 } })).toBe(false)
  expect(validate({ kind: 'a', data: { a: 'ok' }, extra: 1 })).toBe(false)
})

it('keeps alternatives open when another allOf member contributes fields', () => {
  const validate = validator({
    allOf: [
      { properties: { id: { type: 'string' } }, required: ['id'] },
      {
        oneOf: [
          { properties: { kind: { const: 'a' }, a: { type: 'string' } }, required: ['kind', 'a'] },
          { properties: { kind: { const: 'b' }, b: { type: 'number' } }, required: ['kind', 'b'] }
        ]
      }
    ]
  })
  expect(validate({ id: '1', kind: 'a', a: 'ok' })).toBe(true)
  expect(validate({ id: '1', kind: 'b', b: 2 })).toBe(true)
  expect(validate({ id: '1', kind: 'a', a: 'ok', extra: 1 })).toBe(false)
})
