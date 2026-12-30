import os from 'os'
import path from 'path'
import http from 'http'
import fs from '../../utils/filesystem'
import { loadOpenApiFile } from './loadOpenApi'
import { Portman } from '../../Portman'
import { OpenApiParser } from '../../oas'

let directory: string
beforeEach(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-openapi-loader-'))
})
afterEach(async () => {
  await fs.remove(directory)
  jest.restoreAllMocks()
})

it.each(['3.0.3', '3.1.0', '3.2.0'])(
  'loads %s documents and resolves external references',
  async version => {
    const source = path.join(directory, 'api.yaml')
    await fs.outputFile(
      source,
      `openapi: ${version}
info:
  title: Users
  version: '1'
paths:
  /users:
    get:
      operationId: listUsers
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                $ref: './schemas.yaml#/User'
`
    )
    await fs.outputFile(
      path.join(directory, 'schemas.yaml'),
      'User:\n  type: object\n  properties:\n    id:\n      type: integer\n'
    )
    const document = await loadOpenApiFile(source)
    const schema = (document as any).paths['/users'].get.responses['200'].content[
      'application/json'
    ].schema
    expect(schema.properties.id.type).toBe('integer')
    expect(schema.$ref).toBeUndefined()
    expect((document as any).openapi).toBe(version)
  }
)

it.each([undefined, null, [], 'invalid'])(
  'reports a missing or invalid paths object (%s)',
  async paths => {
    const source = path.join(directory, 'api.json')
    await fs.outputJson(source, {
      openapi: '3.2.0',
      info: { title: 'No paths', version: '1' },
      paths
    })
    await expect(loadOpenApiFile(source)).rejects.toThrow(
      'OpenAPI paths object is required to generate a Portman collection'
    )
  }
)

it('accepts an empty paths object', async () => {
  const source = path.join(directory, 'api.json')
  await fs.outputJson(source, {
    openapi: '3.2.0',
    info: { title: 'Empty paths', version: '1' },
    paths: {}
  })
  expect((await loadOpenApiFile(source)).paths).toEqual({})
})

it('honors the circular reference option', async () => {
  const source = path.join(directory, 'api.json')
  await fs.outputJson(source, {
    openapi: '3.2.0',
    info: { title: 'Circular', version: '1' },
    paths: {},
    components: {
      schemas: {
        Node: { type: 'object', properties: { child: { $ref: '#/components/schemas/Node' } } }
      }
    }
  })
  await expect(loadOpenApiFile(source)).rejects.toThrow()
  const document = await loadOpenApiFile(source, { ignoreCircularRefs: true })
  expect(() => JSON.stringify(document)).not.toThrow()
  expect((document as any).components.schemas.Node.properties.child.$ref).toBe(
    '#/components/schemas/Node'
  )
})

it('resolves remote references and relative server URLs against the source URL', async () => {
  const server = http.createServer((request, response) => {
    response.setHeader('Content-Type', 'application/json')
    if (request.url === '/spec/schema.json') {
      response.end(JSON.stringify({ type: 'object', properties: { id: { type: 'integer' } } }))
      return
    }
    response.end(
      JSON.stringify({
        openapi: '3.2.0',
        info: { title: 'Remote', version: '1' },
        servers: [{ url: '/api/{region}' }],
        paths: {
          '/users': {
            servers: [{ url: './files' }],
            get: {
              servers: [{ url: '/v2' }],
              responses: {
                '200': {
                  description: 'OK',
                  content: { 'application/json': { schema: { $ref: './schema.json' } } }
                }
              }
            }
          }
        }
      })
    )
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  try {
    const port = (server.address() as { port: number }).port
    const origin = 'http://127.0.0.1:' + port
    const document: any = await loadOpenApiFile(origin + '/spec/api.json')
    expect(document.servers[0].url).toBe(origin + '/api/{region}')
    expect(document.paths['/users'].servers[0].url).toBe(origin + '/spec/files')
    expect(document.paths['/users'].get.servers[0].url).toBe(origin + '/v2')
    expect(
      document.paths['/users'].get.responses['200'].content['application/json'].schema.properties.id
        .type
    ).toBe('integer')
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close(error => (error ? reject(error) : resolve()))
    )
  }
})

it('allows local redirects on the supplied origin and blocks other loopback origins', async () => {
  let otherRequests = 0
  const other = http.createServer((_request, response) => {
    otherRequests++
    response.end('{}')
  })
  const listen = (server: http.Server) =>
    new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
  const close = (server: http.Server) =>
    new Promise<void>((resolve, reject) =>
      server.close(error => (error ? reject(error) : resolve()))
    )
  await listen(other)
  const otherUrl = 'http://127.0.0.1:' + (other.address() as { port: number }).port
  const server = http.createServer((request, response) => {
    if (request.url === '/entry' || request.url === '/redirect') {
      response.writeHead(302, { location: request.url === '/entry' ? '/api' : otherUrl })
      response.end()
      return
    }
    response.setHeader('Content-Type', 'application/json')
    response.end(
      JSON.stringify({
        openapi: '3.0.3',
        info: { title: 'Local', version: '1' },
        paths: {},
        ...(request.url === '/external'
          ? { components: { schemas: { External: { $ref: otherUrl } } } }
          : {})
      })
    )
  })
  try {
    await listen(server)
    const origin = 'http://127.0.0.1:' + (server.address() as { port: number }).port
    expect((await loadOpenApiFile(origin + '/entry')).info?.title).toBe('Local')
    await expect(loadOpenApiFile(origin + '/redirect')).rejects.toThrow()
    await expect(loadOpenApiFile(origin + '/external')).rejects.toThrow()
    expect(otherRequests).toBe(0)
  } finally {
    if (server.listening) await close(server)
    await close(other)
  }
})

it('runs the OpenCollection CLI flow without the legacy parser', async () => {
  const source = path.join(directory, 'api.json')
  const config = path.join(directory, 'config.json')
  const output = path.join(directory, 'collection.json')
  await fs.outputJson(source, {
    openapi: '3.2.0',
    info: { title: 'Users', version: '1' },
    servers: [{ url: 'https://example.invalid' }],
    paths: {
      '/users': {
        get: { operationId: 'listUsers', responses: { '200': { description: 'OK' } } },
        query: { operationId: 'searchUsers', responses: { '200': { description: 'OK' } } },
        additionalOperations: {
          COPY: { operationId: 'copyUsers', responses: { '200': { description: 'OK' } } }
        }
      }
    }
  })
  await fs.outputJson(config, {})
  const legacy = jest
    .spyOn(OpenApiParser.prototype, 'convert')
    .mockRejectedValue(new Error('legacy parser called'))
  jest.spyOn(console, 'log').mockImplementation(() => undefined)
  const portman = new Portman({
    oaLocal: source,
    portmanConfigPath: config,
    output,
    collectionName: 'Renamed'
  })
  await portman.runOpenCollection()
  expect(legacy).not.toHaveBeenCalled()
  expect((portman.getOpenApi() as any).openapi).toBe('3.2.0')
  expect((portman.getOpenApi() as any).info.title).toBe('Renamed')
  expect((await fs.readJson(output)).info.name).toBe('Renamed')
  expect(
    Object.values(portman.getPortmanCollection()!.operations)
      .map(op => op.source?.method)
      .sort()
  ).toEqual(['COPY', 'GET', 'QUERY'])
})

it('filters OpenAPI input before loading it in the new pipeline', async () => {
  const source = path.join(directory, 'api.json')
  const filter = path.join(directory, 'filter.json')
  const filtered = path.join(directory, 'filtered.yaml')
  const config = path.join(directory, 'config.json')
  const output = path.join(directory, 'collection.json')
  await fs.outputJson(source, {
    openapi: '3.2.0',
    info: { title: 'Filtered', version: '1' },
    paths: {
      '/users': { get: { tags: ['Users'], responses: { '200': { description: 'OK' } } } },
      '/orders': { get: { tags: ['Orders'], responses: { '200': { description: 'OK' } } } }
    }
  })
  await fs.outputJson(filter, { tags: ['Users'] })
  await fs.outputJson(config, {})
  jest.spyOn(console, 'log').mockImplementation(() => undefined)
  const portman = new Portman({
    oaLocal: source,
    filterFile: filter,
    oaOutput: filtered,
    portmanConfigPath: config,
    output
  })
  await portman.runOpenCollection()
  expect(Object.keys((portman.getOpenApi() as any).paths)).toEqual(['/orders'])
  expect((await fs.readJson(output)).item).toHaveLength(1)
})

it.each([
  [
    { get: { parameters: [{ name: 'q', in: 'querystring', content: {} }], responses: {} } },
    'querystring'
  ],
  [
    {
      get: {
        responses: {
          '200': { content: { 'application/x-ndjson': { itemSchema: { type: 'object' } } } }
        }
      }
    },
    'itemSchema'
  ]
])('rejects unsupported 3.2 features instead of silently dropping them', async (item, message) => {
  const source = path.join(directory, 'api.json')
  await fs.outputJson(source, {
    openapi: '3.2.0',
    info: { title: 'Unsupported', version: '1' },
    paths: { '/test': item }
  })
  await expect(loadOpenApiFile(source)).rejects.toThrow(message)
})
