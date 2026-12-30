import http from 'http'
import os from 'os'
import path from 'path'
import { execFile } from 'child_process'
import { promisify } from 'util'
import fs from '../../utils/filesystem'
import { Portman } from '../../Portman'
import { requestAt } from '../core/model'
import { operationFor } from '../utils/openapiReferences'
import { writeBrunoCollection } from '../generators/bruno'
import type { BrunoArtifact } from '../generators/bruno'

const execute = promisify(execFile)

function document(baseUrl: string) {
  const response = {
    description: 'OK',
    content: { 'application/json': { schema: { type: 'object' } } }
  }
  return {
    openapi: '3.2.0',
    info: { title: 'Methods', version: '1' },
    servers: [{ url: baseUrl }],
    paths: {
      '/items/{id}': {
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', example: '42' } }
        ],
        get: { operationId: 'read', responses: { '200': response } },
        query: {
          operationId: 'search',
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { term: { type: 'string', example: 'hello' } }
                }
              }
            }
          },
          responses: { '200': response }
        },
        additionalOperations: {
          COPY: { operationId: 'copy', responses: { '200': response } },
          PROPFIND: { operationId: 'properties', responses: { '200': response } }
        }
      },
      '/only': {
        additionalOperations: { COPY: { operationId: 'copyOnly', responses: { '200': response } } }
      }
    }
  }
}

it('converts and enriches QUERY and additional operations with distinct identities', async () => {
  const spec = document('https://example.invalid')
  const portman = new Portman()
  portman.loadOpenApi(spec as any)
  portman.convert()
  const collection = portman.enrich({
    tests: {
      contractTests: [{ openApiOperationId: 'copy', statusCode: { enabled: true, code: 200 } }]
    }
  })
  const ops = Object.values(collection.operations)
  expect(ops.map(op => op.source?.method).sort()).toEqual([
    'COPY',
    'COPY',
    'GET',
    'PROPFIND',
    'QUERY'
  ])
  const copy = ops.find(op => op.source?.operationId === 'copy')!
  expect(operationFor(spec as any, copy.source)?.operationId).toBe('copy')
  expect(copy.assertions).toEqual(
    expect.arrayContaining([expect.objectContaining({ type: 'status', code: 200 })])
  )
  const query = ops.find(op => op.source?.method === 'QUERY')!
  expect(requestAt(collection.collection, query.itemPath).http?.method).toBe('QUERY')
  const fetcher = jest.fn(
    async (_url: URL | RequestInfo, _init?: RequestInit) =>
      new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
  )
  const report = await portman.execute({ fetch: fetcher as typeof fetch })
  expect(report.summary.failed).toBe(0)
  expect(fetcher.mock.calls.map(([, init]) => init?.method).sort()).toEqual([
    'COPY',
    'COPY',
    'GET',
    'PROPFIND',
    'QUERY'
  ])
  const queryCall = fetcher.mock.calls.find(([, init]) => init?.method === 'QUERY')
  expect(JSON.parse(String(queryCall?.[1]?.body))).toEqual({ term: 'hello' })
  const postman = portman.export({ format: 'postman' }).data as any
  expect(JSON.stringify(postman)).toContain('"method":"QUERY"')
  expect(JSON.stringify(postman)).toContain('"method":"COPY"')
  expect(portman.export({ format: 'http', compatibility: 'warn' }).data).toContain('QUERY ')
  expect(() => portman.export({ format: 'opencollection' })).not.toThrow()
})

it('runs exported Bruno QUERY and custom methods', async () => {
  const seen: string[] = []
  const server = http.createServer((request, response) => {
    seen.push(request.method + ' ' + request.url)
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end('{}')
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-methods-'))
  try {
    const port = (server.address() as { port: number }).port
    const portman = new Portman()
    portman.loadOpenApi(document('http://127.0.0.1:' + port) as any)
    portman.convert()
    portman.enrich({})
    const artifact = portman.export({ format: 'bruno' }).data as BrunoArtifact
    writeBrunoCollection(artifact, dir)
    await execute(path.resolve('node_modules/.bin/bru'), ['run', '-r', '--env', 'Environment 1'], {
      cwd: dir
    })
    expect(seen.sort()).toEqual([
      'COPY /items/42',
      'COPY /only',
      'GET /items/42',
      'PROPFIND /items/42',
      'QUERY /items/42'
    ])
    seen.length = 0
    const report = await portman.execute()
    expect(report.summary.failed).toBe(0)
    expect(seen.sort()).toEqual([
      'COPY /items/42',
      'COPY /only',
      'GET /items/42',
      'PROPFIND /items/42',
      'QUERY /items/42'
    ])
  } finally {
    await fs.remove(dir)
    await new Promise<void>((resolve, reject) =>
      server.close(error => (error ? reject(error) : resolve()))
    )
  }
}, 60000)

it('rejects invalid or duplicate additional method names', () => {
  for (const method of ['GET', 'QUERY', 'BAD METHOD']) {
    const spec = {
      openapi: '3.2.0',
      info: { title: 'Invalid', version: '1' },
      paths: {
        '/test': {
          additionalOperations: { [method]: { responses: { '200': { description: 'OK' } } } }
        }
      }
    }
    const portman = new Portman()
    expect(() => portman.loadOpenApi(spec as any)).toThrow('Invalid additionalOperations method')
  }
})

it('converts a QUERY-only path and retains custom method spelling', async () => {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.2.0',
    info: { title: 'Methods', version: '1' },
    servers: [{ url: 'https://example.invalid' }],
    paths: {
      '/search': { query: { operationId: 'search', responses: { '200': { description: 'OK' } } } },
      '/custom': {
        additionalOperations: {
          'm-Search': {
            operationId: 'custom',
            servers: [{ url: 'https://other.invalid' }],
            responses: { '200': { description: 'OK' } }
          }
        }
      }
    }
  } as any)
  portman.convert()
  const collection = portman.enrich({
    tests: {
      contractTests: [
        { openApiOperation: 'QUERY::/search', statusCode: { enabled: true, code: 200 } }
      ]
    }
  })
  expect(
    Object.values(collection.operations).find(op => op.source?.method === 'QUERY')?.assertions
  ).toHaveLength(1)
  const fetcher = jest.fn(
    async (_url: URL | RequestInfo, _init?: RequestInit) => new Response(null, { status: 200 })
  )
  await portman.execute({ fetch: fetcher as typeof fetch })
  expect(fetcher.mock.calls.map(([url, init]) => [String(url), init?.method])).toEqual(
    expect.arrayContaining([
      ['https://other.invalid/custom', 'm-Search'],
      ['https://example.invalid/search', 'QUERY']
    ])
  )
  expect(() => portman.export({ format: 'bruno' })).toThrow('Bruno CLI uppercases HTTP methods')
  expect(portman.export({ format: 'bruno', compatibility: 'warn' }).report.issues).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ capability: 'http-method-casing', severity: 'warning' })
    ])
  )
})
