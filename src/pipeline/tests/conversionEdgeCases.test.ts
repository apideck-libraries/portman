import { Url } from 'postman-collection'
import { Portman } from '../../Portman'
import { executePortmanCollection } from '../execution/nativeRunner'
import { BrunoOpenApiConverter } from '../input/openapi'
import { completeRequest } from '../input/requestDetails'
import { requestAt } from '../core/model'
import { overwriteRequestPathVariables } from '../core/overwrites/overwriteRequestPathVariables'

const paths = ['/files/{name}.{ext}', '/j/{id}:cancel', '/x/{a},{b}', '/y/{a}-{b}']
const spec = {
  openapi: '3.0.3',
  info: { title: 'Edges', version: '1' },
  servers: [{ url: 'https://example.invalid' }],
  paths: Object.fromEntries(
    paths.map(path => [
      path,
      {
        get: {
          parameters: [...path.matchAll(/\{([^{}]+)\}/g)].map(match => ({
            name: match[1],
            in: 'path',
            required: true,
            schema: { type: 'string', example: match[1] }
          })),
          responses: { '200': { description: 'OK' } }
        }
      }
    ])
  )
}

it('honors native redirect options for converted OpenAPI requests', async () => {
  const collection = new BrunoOpenApiConverter().convert(spec as any)
  const fetcher = jest
    .fn(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: '/next' }
        })
    )
    .mockImplementationOnce(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: '/next' }
        })
    )
  const single = Object.values(collection.operations)[0]
  for (const op of Object.values(collection.operations)) if (op !== single) op.disableAuth = false
  for (const option of [undefined, false]) {
    fetcher.mockClear()
    const report = await executePortmanCollection(collection, {
      variables: { baseUrl: 'https://example.invalid' },
      followRedirects: option,
      fetch: fetcher as typeof fetch
    })
    expect(report.requests.map(request => request.status)).toEqual([302, 302, 302, 302])
    expect(fetcher).toHaveBeenCalledTimes(4)
  }
  const follow = jest
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: '/next' } }))
    .mockResolvedValue(new Response(null, { status: 200 }))
  const report = await executePortmanCollection(collection, {
    variables: { baseUrl: 'https://example.invalid' },
    followRedirects: true,
    fetch: follow as typeof fetch
  })
  expect(report.requests.map(request => request.status)).toEqual([200, 200, 200, 200])
  expect(follow).toHaveBeenCalledTimes(5)
})

it('resolves compound OpenAPI path segments in native, HTTP and Postman outputs', async () => {
  const portman = new Portman()
  portman.loadOpenApi(spec as any)
  portman.convert()
  portman.enrich({})
  const fetcher = jest.fn(async (_url: URL | RequestInfo) => new Response(null, { status: 200 }))
  await portman.execute({
    variables: { baseUrl: 'https://example.invalid' },
    fetch: fetcher as typeof fetch
  })
  expect(fetcher.mock.calls.map(call => String(call[0]))).toEqual([
    'https://example.invalid/files/name.ext',
    'https://example.invalid/j/id:cancel',
    'https://example.invalid/x/a,b',
    'https://example.invalid/y/a-b'
  ])
  const http = portman.export({ format: 'http' }).data as string
  for (const path of ['/files/name.ext', '/j/id:cancel', '/x/a,b', '/y/a-b'])
    expect(http).toContain(path)
  const postman = portman.export({ format: 'postman' }).data as any
  const urls: string[] = []
  const visit = (items: any[]) =>
    items.forEach(item => {
      if (item.item) visit(item.item)
      else urls.push(new Url(item.request.url).toString())
    })
  visit(postman.item)
  expect(urls).toEqual([
    '{{baseUrl}}/files/{{name}}.{{ext}}',
    '{{baseUrl}}/j/{{id}}:cancel',
    '{{baseUrl}}/x/{{a}},{{b}}',
    '{{baseUrl}}/y/{{a}}-{{b}}'
  ])
})

it('resolves embedded path parameters after inserting a path variable', async () => {
  const collection = new BrunoOpenApiConverter().convert(spec as any)
  const op = Object.values(collection.operations).find(
    operation => operation.source?.path === paths[0]
  )!
  const http = requestAt(collection.collection, op.itemPath).http!
  overwriteRequestPathVariables(
    http,
    http.params!,
    [{ key: 'tail', value: 'extra', insert: true }],
    value => value
  )
  const fetcher = jest.fn(async (_url: URL | RequestInfo) => new Response(null, { status: 200 }))
  const report = await executePortmanCollection(collection, {
    variables: { baseUrl: 'https://example.invalid' },
    fetch: fetcher as typeof fetch
  })
  expect(report.summary.failed).toBe(0)
  expect(fetcher.mock.calls.map(call => String(call[0]))).toContain(
    'https://example.invalid/files/name.ext/extra'
  )
})

it('does not send a request with unresolved path placeholders', async () => {
  const collection = new BrunoOpenApiConverter().convert({
    ...spec,
    paths: { [paths[0]]: spec.paths[paths[0]] }
  } as any)
  const op = Object.values(collection.operations)[0]
  const http = requestAt(collection.collection, op.itemPath).http!
  http.url = '{{baseUrl}}/changed/:name.:ext/extra'
  const fetcher = jest.fn(async () => new Response(null, { status: 200 }))
  const report = await executePortmanCollection(collection, {
    variables: { baseUrl: 'https://example.invalid' },
    fetch: fetcher as typeof fetch
  })
  expect(fetcher).not.toHaveBeenCalled()
  expect(JSON.stringify(report)).toContain('Unresolved path parameter: name')
})

it('preserves literal colons in OpenAPI paths alongside real parameters', async () => {
  const collection = new BrunoOpenApiConverter().convert({
    openapi: '3.0.3',
    info: { title: 'Literal colons', version: '1' },
    servers: [{ url: 'https://example.invalid' }],
    paths: {
      '/users/:batch/{batch}': {
        get: {
          parameters: [
            { name: 'batch', in: 'path', required: true, schema: { type: 'string', example: '42' } }
          ],
          responses: { '200': { description: 'OK' } }
        }
      },
      '/users:batch': { get: { responses: { '200': { description: 'OK' } } } }
    }
  } as any)
  const fetcher = jest.fn(async (_url: URL | RequestInfo) => new Response(null, { status: 200 }))
  const report = await executePortmanCollection(collection, {
    variables: { baseUrl: 'https://example.invalid' },
    fetch: fetcher as typeof fetch
  })
  expect(report.summary.failed).toBe(0)
  expect(fetcher.mock.calls.map(call => String(call[0]))).toEqual([
    'https://example.invalid/users/:batch/42',
    'https://example.invalid/users:batch'
  ])
})

it('uses the default response media type for the Accept header', () => {
  const collection = new BrunoOpenApiConverter().convert({
    openapi: '3.0.3',
    info: { title: 'Default response', version: '1' },
    paths: {
      '/users': { get: { responses: { default: { $ref: '#/components/responses/Result' } } } }
    },
    components: {
      responses: {
        Result: {
          description: 'Result',
          content: { 'application/json': { schema: { type: 'object' } } }
        }
      }
    }
  } as any)
  const op = Object.values(collection.operations)[0]
  expect(requestAt(collection.collection, op.itemPath).http?.headers).toEqual(
    expect.arrayContaining([expect.objectContaining({ name: 'Accept', value: 'application/json' })])
  )
})

it.each([
  [{ '204': {}, '400': { 'application/problem+json': {} } }, 'application/problem+json'],
  [{ '200': {}, '201': { 'application/json': {} } }, 'application/json'],
  [{ '200': {}, default: { 'application/json': {} } }, 'application/json'],
  [{ '404': { 'application/json': {} } }, 'application/json']
])('selects a response with content for Accept', (responses, expected) => {
  const collection = new BrunoOpenApiConverter().convert({
    openapi: '3.0.3',
    info: { title: 'Media types', version: '1' },
    paths: {
      '/users': {
        get: {
          responses: Object.fromEntries(
            Object.entries(responses).map(([code, content]) => [
              code,
              { description: 'Response', ...(Object.keys(content).length ? { content } : {}) }
            ])
          )
        }
      }
    }
  } as any)
  const op = Object.values(collection.operations)[0]
  const headers = requestAt(collection.collection, op.itemPath).http?.headers || []
  expect(headers.find(header => header.name.toLowerCase() === 'accept')?.value).toBe(expected)
})

it('preserves an explicitly configured Accept header', () => {
  const collection = new BrunoOpenApiConverter().convert({
    openapi: '3.0.3',
    info: { title: 'Explicit header', version: '1' },
    paths: {
      '/users': {
        get: {
          parameters: [
            { name: 'Accept', in: 'header', schema: { type: 'string', example: 'text/csv' } }
          ],
          responses: { '200': { description: 'OK', content: { 'application/json': {} } } }
        }
      }
    }
  } as any)
  const op = Object.values(collection.operations)[0]
  const headers = requestAt(collection.collection, op.itemPath).http?.headers || []
  expect(headers.find(header => header.name.toLowerCase() === 'accept')?.value).toBe('text/csv')
})

it('removes duplicate scalar query parameters while preserving exploded arrays', () => {
  const document = {
    paths: {
      '/x': {
        parameters: [{ name: 'q', in: 'query', schema: { type: 'string' } }],
        get: {
          parameters: [
            { name: 'q', in: 'query', schema: { type: 'string', example: 'operation' } },
            { name: 'tags', in: 'query', schema: { type: 'array', items: { type: 'string' } } }
          ]
        }
      }
    }
  }
  const item: any = {
    http: {
      url: '{{baseUrl}}/x',
      params: [
        { type: 'query', name: 'q', value: 'path' },
        { type: 'query', name: 'q', value: 'operation' },
        { type: 'query', name: 'tags', value: 'a' },
        { type: 'query', name: 'tags', value: 'b' }
      ]
    }
  }
  completeRequest(item, document, '/x', 'GET', {})
  expect(item.http.params.map((p: any) => [p.name, p.value])).toEqual([
    ['q', 'operation'],
    ['tags', 'a'],
    ['tags', 'b']
  ])
})
