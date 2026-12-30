import { Portman } from '../../Portman'
import { createBehaviorRunner, BehaviorResponse } from '../../__tests__/testUtils/postmanBehavior'
import { requestAt } from '../core/model'
import type { OpenApiDocument } from '../core/model'
import { evaluateAssertion } from '../execution/nativeAssertions'

const spec: OpenApiDocument = {
  openapi: '3.0.3',
  info: { title: 'Feature parity', version: '1' },
  servers: [{ url: 'https://example.com' }],
  paths: {
    '/form': {
      post: {
        operationId: 'form',
        parameters: [
          { name: 'filter[name]', in: 'query', schema: { type: 'string', example: 'old' } },
          { name: 'filter[status]', in: 'query', schema: { type: 'string', example: 'old' } }
        ],
        requestBody: {
          content: {
            'application/x-www-form-urlencoded': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string', example: 'Alice' },
                  optional: { type: 'string', example: 'extra' }
                }
              }
            }
          }
        },
        responses: { '200': { description: 'OK' } }
      }
    },
    '/next': {
      get: { operationId: 'next', responses: { '200': { description: 'OK' } } }
    }
  }
}

function create(config: any = {}) {
  const portman = new Portman()
  portman.loadOpenApi(spec)
  portman.convert()
  portman.enrich(config)
  return portman
}

function operation(portman: Portman, id: string) {
  const collection = portman.getPortmanCollection()!
  const op = Object.values(collection.operations).find(o => o.source?.operationId === id)!
  return { op, http: requestAt(collection.collection, op.itemPath).http! }
}

it('updates every matching query entry and form field while retaining optional defaults', () => {
  const portman = create({
    globals: { valueReplacements: { in: 'replacement' } },
    overwrites: [
      {
        openApiOperationId: 'form',
        overwriteRequestQueryParams: [{ key: 'filter[*]', value: 'new' }],
        overwriteRequestBody: [
          { key: 'name', value: 'Bob' },
          { key: 'added', value: 'yes' }
        ]
      }
    ]
  })
  const { http } = operation(portman, 'form')
  expect(
    http.params?.filter(p => p.type === 'query' && p.name.startsWith('filter[')).map(p => p.value)
  ).toEqual(['new', 'new'])
  const body = http.body as any
  expect(body.type).toBe('form-urlencoded')
  expect(body.data).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: 'name', value: 'Bob' }),
      expect.objectContaining({ name: 'optional', disabled: true }),
      expect.objectContaining({ name: 'added', value: 'yes' })
    ])
  )
  expect(() => portman.export({ format: 'postman' })).not.toThrow()
})

it('preserves disabled form fields when overwriting their values', () => {
  for (const disable of [undefined, false]) {
    const portman = create({
      overwrites: [
        {
          openApiOperationId: 'form',
          overwriteRequestBody: [{ key: 'optional', value: 'updated', disable }]
        }
      ]
    })
    const body = operation(portman, 'form').http.body as any
    expect(body.data.find((entry: any) => entry.name === 'optional')).toMatchObject({
      value: 'updated',
      disabled: true
    })
  }
})

it('preserves explicit overwrites and control fields after global replacements', () => {
  const portman = create({
    globals: { valueReplacements: { in: 'replacement' } },
    overwrites: [
      { openApiOperationId: 'next', overwriteRequestHeaders: [{ key: 'X-Test', value: 'inside' }] }
    ]
  })
  expect(operation(portman, 'next').http.headers).toEqual(
    expect.arrayContaining([expect.objectContaining({ name: 'X-Test', value: 'inside' })])
  )
  expect(operation(portman, 'next').http.method).toBe('GET')
  expect(() => portman.export({ format: 'postman' })).not.toThrow()
})

it('places integration steps under their named flow and integration root', () => {
  const portman = create({
    tests: {
      integrationTests: [
        {
          name: 'Flow',
          operations: [
            {
              openApiOperationId: 'next',
              variations: [{ name: 's1' }]
            }
          ]
        }
      ]
    }
  })
  const items = portman.getPortmanCollection()!.collection.items as any[]
  const root = items.find(item => item.info?.name === 'Integration Tests')
  expect(root.items[0].info.name).toBe('Flow')
  expect(root.items[0].items[0].info.name).toBe('s1')
  expect(() => portman.export({ format: 'postman' })).not.toThrow()
})

it('resolves variables in generated checks and native assertions for passing and failing responses', async () => {
  const portman = create({
    tests: {
      contentTests: [
        {
          openApiOperationId: 'next',
          responseBodyTests: [
            {
              key: 'name',
              value: '{{expected}}',
              contains: '{{part}}',
              oneOf: ['{{expected}}'],
              length: '{{size}}',
              minLength: '{{size}}',
              maxLength: '{{size}}'
            }
          ],
          responseHeaderTests: [
            {
              key: 'X-Name',
              value: '{{expected}}',
              contains: '{{part}}',
              oneOf: ['{{expected}}'],
              length: '{{size}}'
            }
          ]
        }
      ]
    }
  })
  const { op } = operation(portman, 'next')
  const raw = portman.export({ format: 'postman' }).data as any
  const find = (items: any[]): any => {
    for (const item of items) {
      if (item.item) {
        const result = find(item.item)
        if (result) return result
      } else if (item.request?.method === 'GET') return item
    }
  }
  const item = find(raw.item)
  const runner = await createBehaviorRunner()
  const vars = { expected: 'Alice', part: 'lic', size: '5' }
  try {
    for (const name of ['Alice', 'Bob']) {
      const response: BehaviorResponse = {
        code: 200,
        body: JSON.stringify({ name }),
        headers: [{ key: 'X-Name', value: name }],
        responseTime: 1
      }
      const result = await runner.run(item.event, item.request, response, { variables: vars })
      expect(result.error).toBeUndefined()
      const native = op.assertions.map(a =>
        evaluateAssertion(
          a,
          {
            status: 200,
            elapsedMs: 1,
            body: { name },
            text: response.body,
            headers: { 'x-name': name }
          },
          vars
        )
      )
      expect(result.assertions.map(a => [a.name, a.passed])).toEqual(
        native.map(a => [a.name, a.passed])
      )
      expect(result.assertions.some(a => !a.passed)).toBe(name === 'Bob')
    }
  } finally {
    runner.dispose()
  }
})

it('carries collection variables between requests in the behavior harness', async () => {
  const runner = await createBehaviorRunner()
  const response: BehaviorResponse = {
    code: 200,
    body: '{"id":"lead-42"}',
    headers: [],
    responseTime: 1
  }
  const request = { method: 'GET', url: 'https://example.com' }
  try {
    const first = await runner.run(
      [
        {
          listen: 'test',
          script: { exec: 'pm.collectionVariables.set("leads_id", pm.response.json().id);' }
        }
      ],
      request,
      response
    )
    const second = await runner.run(
      [
        {
          listen: 'test',
          script: {
            exec: 'pm.test("chained", () => pm.expect(pm.collectionVariables.get("leads_id")).to.equal("lead-42"));'
          }
        }
      ],
      request,
      response,
      first
    )
    expect(second.error).toBeUndefined()
    expect(second.assertions).toEqual([{ name: 'chained', passed: true, skipped: false }])
  } finally {
    runner.dispose()
  }
})

it('replaces JSON values without changing keys or JSON structure', () => {
  const input = JSON.parse(JSON.stringify(spec)) as any
  input.paths['/form'].post.requestBody.content = {
    'application/json': {
      schema: { type: 'object', properties: { thing: { type: 'string' } } },
      example: { thing: 'inside' }
    }
  }
  const portman = new Portman()
  portman.loadOpenApi(input)
  portman.convert()
  portman.enrich({ globals: { valueReplacements: { in: 'replacement' } } })
  const body = operation(portman, 'form').http.body as any
  expect(JSON.parse(body.data)).toEqual({ thing: 'replacement' })
  expect(() => portman.export({ format: 'postman' })).not.toThrow()
})

it('inserts typed multipart fields and reports explicit test replacement', () => {
  const input = JSON.parse(JSON.stringify(spec)) as any
  input.paths['/form'].post.requestBody.content = {
    'multipart/form-data': {
      schema: {
        type: 'object',
        required: ['name'],
        properties: { name: { type: 'string', example: 'Alice' } }
      }
    }
  }
  const portman = new Portman()
  portman.loadOpenApi(input)
  portman.convert()
  portman.enrich({
    overwrites: [
      { openApiOperationId: 'form', overwriteRequestBody: [{ key: 'extra', value: 'yes' }] }
    ],
    tests: {
      contractTests: [{ openApiOperationId: 'form', statusSuccess: { enabled: true } }],
      extendTests: [
        {
          openApiOperationId: 'form',
          overwrite: true,
          tests: ['console.log("one")', 'console.log("two")']
        }
      ]
    }
  })
  expect((operation(portman, 'form').http.body as any).data).toEqual(
    expect.arrayContaining([expect.objectContaining({ name: 'extra', type: 'text', value: 'yes' })])
  )
  const result = portman.export({ format: 'postman' })
  expect(result.report.omittedAssertions.length).toBeGreaterThan(0)
  expect(result.report.issues).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ severity: 'warning', capability: 'custom-script' })
    ])
  )
  expect(JSON.stringify(result.data)).toContain('console.log(\\"two\\")')
})

describe('contract option configurations', () => {
  const cases = [
    ['statusSuccess', { enabled: true }, 'status'],
    ['statusCode', { enabled: true, code: 200 }, 'status'],
    ['responseTime', { enabled: true, maxMs: 100 }, 'time'],
    ['contentType', { enabled: true }, 'header'],
    ['jsonBody', { enabled: true }, 'json'],
    ['schemaValidation', { enabled: true, additionalProperties: false }, 'json-schema'],
    ['headersPresent', { enabled: true }, 'header']
  ] as const

  it.each(cases)('generates %s from a selected response', (option, setting, type) => {
    const input = JSON.parse(JSON.stringify(spec)) as any
    input.paths['/next'].get.responses['200'] = {
      description: 'OK',
      headers: { 'X-Id': { required: true, schema: { type: 'string' } } },
      content: {
        'application/json': { schema: { type: 'object', properties: { id: { type: 'string' } } } }
      }
    }
    const portman = new Portman()
    portman.loadOpenApi(input)
    portman.convert()
    portman.enrich({
      tests: { contractTests: [{ openApiOperationId: 'next', [option]: setting }] }
    })
    const assertions = operation(portman, 'next').op.assertions
    expect(assertions).toHaveLength(1)
    expect(assertions[0].type).toBe(type)
    expect(() => portman.export({ format: 'postman' })).not.toThrow()
  })

  it.each([
    { openApiOperationId: 'next' },
    { openApiOperationIds: ['next'] },
    { openApiOperation: 'GET::/next' }
  ])('targets the same operation with each selector', selector => {
    const portman = create({
      tests: { contractTests: [{ ...selector, statusSuccess: { enabled: true } }] }
    })
    expect(operation(portman, 'next').op.assertions).toHaveLength(1)
    expect(operation(portman, 'form').op.assertions).toHaveLength(0)
  })

  it('honors operation exclusions on individual contract checks', () => {
    const portman = create({
      tests: {
        contractTests: [
          {
            openApiOperationIds: ['next', 'form'],
            statusSuccess: { enabled: true, excludeForOperations: ['next'] }
          }
        ]
      }
    })
    expect(operation(portman, 'next').op.assertions).toHaveLength(0)
    expect(operation(portman, 'form').op.assertions).toHaveLength(1)
  })
})
