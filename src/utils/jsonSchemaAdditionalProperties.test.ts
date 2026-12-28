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

it.each(['oneOf'])('rejects fields belonging only to another standalone %s variant', keyword => {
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
})

it.each(['oneOf'])('closes nested objects independently in standalone %s variants', keyword => {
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
})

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

it('validates standalone variants with optional fields', () => {
  const validate = validator({
    oneOf: [
      { type: 'object', properties: { value: { type: 'string' }, a: { type: 'boolean' } } },
      { type: 'object', properties: { value: { type: 'number' }, b: { type: 'boolean' } } }
    ]
  })
  expect(validate({ value: 'text', a: true })).toBe(true)
  expect(validate({ value: 3, b: true })).toBe(true)
  expect(validate({ value: 'text', a: true, b: true })).toBe(false)
})

it('rejects fields from the other standalone variant and extras in its data', () => {
  const validate = validator({
    oneOf: [
      {
        properties: {
          kind: { const: 'a' },
          a: { type: 'string' },
          data: { properties: { x: { type: 'string' } } }
        },
        required: ['kind']
      },
      {
        properties: {
          kind: { const: 'b' },
          b: { type: 'number' },
          data: { properties: { y: { type: 'number' } } }
        },
        required: ['kind']
      }
    ]
  })
  expect(validate({ kind: 'a', a: 'ok', data: { x: 'ok' } })).toBe(true)
  expect(validate({ kind: 'a', a: 'ok', b: 2 })).toBe(false)
  expect(validate({ kind: 'a', data: { x: 'ok', extra: 1 } })).toBe(false)
})

it('handles a 40-type recursive graph without searching combinations of branches', () => {
  const definitions: Record<string, object> = {}
  for (let i = 0; i < 40; i++) {
    const next = { $ref: `#/definitions/Type${(i + 1) % 40}` }
    const other = { $ref: `#/definitions/Type${(i + 7) % 40}` }
    definitions[`Type${i}`] = {
      type: 'object',
      properties: { id: { type: 'string' }, next },
      oneOf: [
        { properties: { next }, required: ['next'] },
        { properties: { next: other }, required: ['next'] },
        { properties: { next: { $ref: `#/definitions/Type${(i + 13) % 40}` } }, required: ['next'] }
      ]
    }
  }
  const result = withAdditionalProperties({ $ref: '#/definitions/Type0', definitions }, false)
  expect(result.definitions.Type0).toBeDefined()
  expect(JSON.stringify(result).length).toBeLessThan(500000)
})

it('warns once when overlapping property schemas must remain open', () => {
  const warnings: string[] = []
  const schema = {
    allOf: [
      { properties: { data: { properties: { id: { type: 'string' } } } } },
      { properties: { data: { properties: { label: { type: 'string' } } } } }
    ]
  }
  const strict = withAdditionalProperties(schema, false, message => warnings.push(message))
  const validate = new Ajv({ strict: false }).compile(strict)
  expect(validate({ data: { id: 'a', label: 'b' } })).toBe(true)
  expect(validate({ data: { id: 'a', label: 'b', extra: 1 } })).toBe(true)
  expect(validate({ data: { id: 'a' }, extra: 1 })).toBe(false)
  expect(warnings).toHaveLength(1)
  expect(warnings[0]).toContain('overlapping property schemas')
})

it('leaves scopes with unresolved references open and warns', () => {
  const warnings: string[] = []
  const strict = withAdditionalProperties(
    {
      properties: { id: { type: 'string' } },
      allOf: [{ $ref: 'external.json#/Thing' }]
    },
    false,
    message => warnings.push(message)
  )
  expect(strict).not.toHaveProperty('additionalProperties')
  expect(warnings).toEqual([expect.stringContaining('unresolved references')])
})

it('preserves overlapping referenced fields in composed schemas', () => {
  const doc = {
    components: {
      schemas: {
        A: { properties: { data: { properties: { id: { type: 'string' } } } } },
        B: { properties: { data: { properties: { label: { type: 'string' } } } } }
      }
    }
  }
  const embedded = embedRefDefinitions(
    {
      allOf: [{ $ref: '#/components/schemas/A' }, { $ref: '#/components/schemas/B' }]
    },
    doc
  )
  const validate = new Ajv({ strict: false }).compile(
    withAdditionalProperties(embedded.schema, false, () => {})
  )
  expect(validate({ data: { id: 'a', label: 'b' } })).toBe(true)
  expect(validate({ data: { id: 1, label: 'b' } })).toBe(false)
  expect(validate({ data: { id: 'a', label: 'b' }, extra: 1 })).toBe(false)
})

it('allows fields from multiple anyOf variants while rejecting unknown root fields', () => {
  const validate = validator({
    anyOf: [
      {
        properties: {
          kind: { const: 'a' },
          a: { type: 'string' },
          data: { properties: { x: { type: 'string' } } }
        },
        required: ['kind']
      },
      {
        properties: {
          kind: { const: 'b' },
          b: { type: 'number' },
          data: { properties: { y: { type: 'number' } } }
        },
        required: ['kind']
      }
    ]
  })
  expect(validate({ kind: 'a', a: 'ok', b: 2 })).toBe(true)
  expect(validate({ kind: 'a', data: { x: 'ok', extra: 1 } })).toBe(true)
  expect(validate({ kind: 'a', extra: 1 })).toBe(false)
  expect(validate({ kind: 'a', a: 2 })).toBe(false)
})

it('does not turn an originally ambiguous oneOf into a valid response', () => {
  const schema = {
    oneOf: [{ properties: { a: { type: 'string' } } }, { properties: { b: { type: 'number' } } }]
  }
  const original = new Ajv({ strict: false }).compile(schema)
  const validate = validator(schema)
  expect(original({ a: 'ok' })).toBe(false)
  expect(validate({ a: 'ok' })).toBe(false)
})

it('closes identical overlapping property definitions', () => {
  const warnings: string[] = []
  const validate = new Ajv({ strict: false }).compile(
    withAdditionalProperties(
      {
        allOf: [
          { properties: { data: { type: 'object', properties: { id: { type: 'string' } } } } },
          { properties: { data: { properties: { id: { type: 'string' } }, type: 'object' } } }
        ]
      },
      false,
      message => warnings.push(message)
    )
  )
  expect(validate({ data: { id: 'a' } })).toBe(true)
  expect(validate({ data: { id: 'a', extra: 1 } })).toBe(false)
  expect(warnings).toEqual([])
})

it('accepts a response matching multiple anyOf branches and nullable alternatives', () => {
  const validate = validator({
    anyOf: [
      { type: 'null' },
      { type: 'object', properties: { a: { type: 'string' } }, required: ['a'] },
      { type: 'object', properties: { b: { type: 'number' } }, required: ['b'] }
    ]
  })
  expect(validate(null)).toBe(true)
  expect(validate({ a: 'ok', b: 2 })).toBe(true)
  expect(validate({ a: 'ok', extra: 1 })).toBe(false)
})
