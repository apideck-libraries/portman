jest.setTimeout(30000)

import { Portman } from '../Portman'
import { requestAt } from './model'
import type { OpenApiDocument } from './model'
import { evaluateAssertion } from './nativeAssertions'
import { renderAssertion } from './render'

const spec: OpenApiDocument = {
  openapi: '3.0.3',
  info: { title: 'Regression', version: '1' },
  servers: [{ url: 'https://api.example.com' }],
  security: [{ bearerAuth: [] }],
  components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } } },
  paths: {
    '/users/{id}': {
      post: {
        operationId: 'updateUser',
        summary: 'Update user',
        description: 'Update a user',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', example: '42' } },
          {
            name: 'limit',
            in: 'query',
            required: true,
            schema: { type: 'string', example: 'old' }
          },
          {
            name: 'X-Test',
            in: 'header',
            required: true,
            schema: { type: 'string', example: 'old' }
          }
        ],
        requestBody: {
          content: {
            'application/json': {
              example: { id: 42, created_at: 'yesterday', name: 'Alice' },
              schema: {
                type: 'object',
                properties: {
                  id: { type: 'integer', readOnly: true },
                  created_at: { type: 'string', readOnly: true },
                  name: { type: 'string' }
                }
              }
            }
          }
        },
        responses: { '200': { description: 'Updated' } }
      }
    },
    '/public': {
      get: { operationId: 'public', security: [], responses: { '200': { description: 'OK' } } }
    }
  }
}

function pipeline(document: OpenApiDocument = spec): Portman {
  const portman = new Portman()
  portman.loadOpenApi(document)
  portman.convert()
  portman.enrich({})
  return portman
}

function operation(portman: Portman, id: string) {
  return Object.values(portman.getPortmanCollection()!.operations).find(
    op => op.source?.operationId === id
  )!
}

it('applies default overwrites, inserts, appends and operation templates', () => {
  const portman = pipeline()
  const enriched = portman.enrich({
    overwrites: [
      {
        openApiOperationId: 'updateUser',
        overwriteRequestHeaders: [
          { key: 'X-Test', value: '-new', overwrite: false },
          { key: 'X-New', value: '<operationId>' }
        ],
        overwriteRequestQueryParams: [
          { key: 'limit', value: 'new' },
          { key: 'extra', value: '<method>' }
        ],
        overwriteRequestPathVariables: [{ key: 'id', value: '<operationId>' }],
        overwriteRequestBody: [
          { key: 'name', value: 'Bob' },
          { key: 'extra', value: '<operationId>' }
        ]
      }
    ]
  })
  const op = Object.values(enriched.operations).find(o => o.source?.operationId === 'updateUser')!
  const http = requestAt(enriched.collection, op.itemPath).http!
  expect(http.headers).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: 'X-Test', value: 'old-new' }),
      expect.objectContaining({ name: 'X-New', value: 'updateUser' })
    ])
  )
  expect(http.params).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: 'limit', value: 'new' }),
      expect.objectContaining({ name: 'extra', value: 'post' }),
      expect.objectContaining({ name: 'id', value: 'updateUser' })
    ])
  )
  expect(JSON.parse((http.body as any).data)).toMatchObject({ name: 'Bob', extra: 'updateUser' })
})

it('preserves legacy bearer variables and never inherits auth for public operations', () => {
  const portman = pipeline()
  const data = portman.export({ format: 'postman' }).data as any
  expect(JSON.stringify(data)).toContain('{{bearerToken}}')
  const publicOp = operation(portman, 'public')
  expect(publicOp.disableAuth).toBe(true)
  const find = (items: any[]): any[] =>
    items.flatMap(item => (item.item ? find(item.item) : [item]))
  const publicRequest = find(data.item).find(
    item => item.name === '/public' || item.name === 'public'
  ).request
  expect(publicRequest.auth.type).toBe('noauth')
  expect(() => portman.export({ format: 'opencollection' })).not.toThrow()
})

it('does not apply global credential overrides to explicitly public operations', () => {
  const portman = pipeline()
  const result = portman.enrich({
    globals: { securityOverwrites: { bearer: { token: '{{custom}}' } } }
  })
  expect(result.collection.request?.auth).toBeUndefined()
  expect(operation(portman, 'public').disableAuth).toBe(true)
  expect(
    requestAt(result.collection, operation(portman, 'updateUser').itemPath).http?.auth
  ).toMatchObject({ type: 'bearer', token: '{{custom}}' })
  expect(() => portman.export({ format: 'opencollection' })).not.toThrow()
})

it('keeps variation identities valid after folder ordering', () => {
  const portman = pipeline()
  const result = portman.enrich({
    globals: { orderOfFolders: ['Variation Tests'] },
    tests: {
      variationTests: [
        { openApiOperationId: 'updateUser', variations: [{ name: 'Unauthorized', tests: {} }] }
      ]
    }
  })
  const variation = Object.values(result.operations).find(op =>
    op.requestId.startsWith('variation_')
  )!
  expect(requestAt(result.collection, variation.itemPath).info?.name).toBe(
    'Update user[Unauthorized]'
  )
  expect(() => portman.export({ format: 'postman' })).not.toThrow()
})

it('resolves wildcard response paths in native and generated assertions', () => {
  const assertion = {
    type: 'body' as const,
    name: 'urls',
    path: 'data.websites[*].url',
    check: { contains: 'https://' }
  }
  const response = {
    status: 200,
    elapsedMs: 1,
    headers: {},
    text: '',
    body: { data: { websites: [{ url: 'https://example.com' }, { url: 'https://example.org' }] } }
  }
  expect(evaluateAssertion(assertion, response).passed).toBe(true)
  expect(
    evaluateAssertion({ ...assertion, check: { equals: 'https://example.org' } }, response).passed
  ).toBe(true)
  expect(evaluateAssertion({ ...assertion, check: { equals: 'missing' } }, response).passed).toBe(
    false
  )
  expect(
    evaluateAssertion(
      { ...assertion, check: { exists: false } },
      {
        ...response,
        body: { data: { websites: [] } }
      }
    ).passed
  ).toBe(true)
  const script = renderAssertion(assertion, 'postman')
  expect(script).toContain('flatMap')
})

it('omits readOnly fields from request examples and preserves descriptions', () => {
  const portman = pipeline()
  const op = operation(portman, 'updateUser')
  const http = requestAt(portman.getPortmanCollection()!.collection, op.itemPath).http!
  expect(JSON.parse((http.body as any).data)).toEqual({ name: 'Alice' })
  expect((portman.getOpenCollection() as any).items).toBeDefined()
  const postman = portman.export({ format: 'postman' }).data as any
  const flatten = (items: any[]): any[] =>
    items.flatMap(item => (item.item ? flatten(item.item) : [item]))
  expect(JSON.stringify(flatten(postman.item).find(item => item.name === 'Update user'))).toContain(
    'Update a user'
  )
})

it('skips unmatched operations in wildcard contract tests', () => {
  const input = JSON.parse(JSON.stringify(spec))
  input.paths['/public'].get.responses = { '404': { description: 'Not found' } }
  const portman = pipeline(input)
  expect(() =>
    portman.enrich({
      tests: { contractTests: [{ openApiOperation: '*::/*', statusSuccess: { enabled: true } }] }
    })
  ).not.toThrow()
  expect(operation(portman, 'public').assertions).toHaveLength(0)
})

it('keeps request IDs stable when paths are reordered', () => {
  const first = pipeline()
  const reordered = JSON.parse(JSON.stringify(spec))
  reordered.paths = Object.fromEntries(Object.entries(reordered.paths).reverse())
  const second = pipeline(reordered)
  expect(operation(first, 'updateUser').requestId).toBe(operation(second, 'updateUser').requestId)
  expect(operation(first, 'public').requestId).toBe(operation(second, 'public').requestId)
})
