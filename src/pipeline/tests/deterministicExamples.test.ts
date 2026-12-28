import { Portman } from '../../Portman'
import { requestAt } from '../core/model'
import { addDeterministicExamples } from '../input/deterministicExamples'

const spec = {
  openapi: '3.0.3',
  info: { title: 'Examples', version: '1' },
  servers: [{ url: 'https://example.com' }],
  paths: {
    '/users': {
      post: {
        operationId: 'create',
        parameters: [
          { name: 'limit', in: 'query', required: true, schema: { type: 'integer', minimum: 10 } },
          {
            name: 'explicit',
            in: 'query',
            required: true,
            example: 'chosen',
            schema: { type: 'string' }
          }
        ],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'email', 'count'],
                properties: {
                  name: { type: 'string' },
                  email: { type: 'string', format: 'email' },
                  count: { type: 'integer', minimum: 10 },
                  flag: { type: 'boolean' },
                  choice: { type: 'string', enum: ['second', 'first'] },
                  defaulted: { type: 'integer', default: 42 },
                  example: { type: 'string', example: 'documented' },
                  short: { type: 'string', minLength: 3, maxLength: 5 }
                }
              }
            }
          }
        },
        responses: { '200': { description: 'OK' } }
      }
    }
  }
}

function converted() {
  const portman = new Portman()
  portman.loadOpenApi(spec as any)
  const collection = portman.convert()
  const op = Object.values(collection.operations)[0]
  return requestAt(collection.collection, op.itemPath).http!
}

it('generates stable, useful values for missing examples', () => {
  const first = converted()
  const second = converted()
  expect(first).toEqual(second)
  expect(first.params).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: 'limit', value: '10' }),
      expect.objectContaining({ name: 'explicit', value: 'chosen' })
    ])
  )
  const body = first.body as any
  expect(body.type).toBe('json')
  expect(JSON.parse(body.data)).toMatchObject({
    name: 'string',
    email: 'user@example.com',
    count: 10,
    flag: true,
    choice: 'second',
    defaulted: 42,
    example: 'documented',
    short: 'strin'
  })
})

it('respects numeric bounds and common patterns and warns for unsupported patterns', () => {
  const properties = {
    code: { type: 'string', pattern: '^[A-Z]{2}[0-9]{3}$' },
    decimal: { type: 'number', minimum: 0.15, maximum: 0.16 },
    multiple: { type: 'integer', minimum: 4, multipleOf: 1.5 },
    exclusive: { type: 'number', exclusiveMinimum: 1, exclusiveMaximum: 2 },
    unsupported: { type: 'string', pattern: '^(?=ZZZ)Z+$' },
    explicit: { type: 'string', example: '', default: 'fallback' }
  }
  const input = {
    paths: {
      '/test': {
        post: {
          requestBody: {
            content: { 'application/json': { schema: { type: 'object', properties } } }
          }
        }
      }
    }
  }
  const warnings = addDeterministicExamples(input)
  expect(properties.code).toHaveProperty('example', 'AA000')
  expect(properties.decimal).toHaveProperty('example', 0.15)
  expect(properties.multiple).toHaveProperty('example', 6)
  expect(properties.exclusive).toHaveProperty('example', 1.5)
  expect(properties.explicit.example).toBe('')
  expect(warnings).toHaveLength(1)
  expect(warnings[0]).toContain('provide an explicit example')
})

it('skips unsafe patterns and bounds generated string examples', () => {
  const properties = {
    nested: { type: 'string', pattern: '^(a+)+b$', minLength: 32 },
    tooLong: { type: 'string', minLength: 4097 },
    atLimit: { type: 'string', pattern: '^[a-z]+$', minLength: 4096 },
    explicit: { type: 'string', pattern: '^(a+)+b$', example: 'ab' }
  }
  const input = {
    paths: {
      '/test': {
        post: {
          requestBody: {
            content: { 'application/json': { schema: { type: 'object', properties } } }
          }
        }
      }
    }
  }
  const warnings = addDeterministicExamples(input)
  expect(properties.nested).not.toHaveProperty('example')
  expect(properties.tooLong).not.toHaveProperty('example')
  expect((properties.atLimit as any).example).toHaveLength(4096)
  expect(properties.explicit.example).toBe('ab')
  expect(warnings).toHaveLength(2)
  expect(warnings.every(warning => warning.includes('provide an explicit example'))).toBe(true)
})

it('generates examples for supported alternatives and character classes', () => {
  const patterns = ['^(abc|def)$', '^\\S+@\\S+$', '^[^\\s]+$', '^.+$', '^(?:EUR|USD)$']
  const properties = Object.fromEntries(
    patterns.map((pattern, index) => ['field' + index, { type: 'string', pattern }])
  )
  const input = {
    paths: {
      '/test': {
        post: {
          requestBody: {
            content: { 'application/json': { schema: { type: 'object', properties } } }
          }
        }
      }
    }
  }
  expect(addDeterministicExamples(input)).toEqual([])
  expect(Object.values(properties).map((schema: any) => schema.example)).toEqual([
    'abc',
    'A@A',
    'A',
    'A',
    'EUR'
  ])
})
