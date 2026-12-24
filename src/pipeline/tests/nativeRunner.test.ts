import http from 'http'
import { Portman } from '../../Portman'
import { executePortmanCollection } from '../execution/nativeRunner'

it('executes requests in order, applies assignments and reports failed assertions', async () => {
  const seen: string[] = []
  const server = http.createServer((req, res) => {
    seen.push(req.url || '')
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ id: 42 }))
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  try {
    const port = (server.address() as { port: number }).port
    const portman = new Portman()
    portman.loadOpenApi({
      openapi: '3.0.3',
      info: { title: 'Native', version: '1' },
      servers: [{ url: 'http://127.0.0.1:' + port }],
      paths: {
        '/first': { get: { operationId: 'first', responses: { '200': { description: 'OK' } } } },
        '/second': {
          get: {
            operationId: 'second',
            parameters: [
              {
                name: 'id',
                in: 'query',
                required: true,
                schema: { type: 'string', example: '{{savedId}}' }
              }
            ],
            responses: { '200': { description: 'OK' } }
          }
        }
      }
    })
    portman.convert()
    portman.enrich({
      tests: {
        contractTests: [
          { openApiOperationId: 'first', statusSuccess: { enabled: true } },
          { openApiOperationId: 'second', statusCode: { enabled: true, code: 404 } }
        ]
      },
      assignVariables: [
        {
          openApiOperationId: 'first',
          collectionVariables: [{ name: 'savedId', responseBodyProp: 'id' }]
        }
      ]
    })
    const report = await portman.execute()
    expect(seen).toEqual(['/first', '/second?id=42'])
    expect(report.summary).toMatchObject({
      requests: 2,
      passed: 1,
      failed: 1,
      assertions: 2,
      failedAssertions: 1
    })
    expect(report.requests[1].assertions[0].passed).toBe(false)
    expect(JSON.stringify(report)).not.toContain('savedId')
    await expect(portman.execute({ environment: 'missing' })).rejects.toThrow('Unknown environment')
    await expect(portman.execute({ timeoutMs: 0 })).rejects.toThrow('positive number')
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close(error => (error ? reject(error) : resolve()))
    )
  }
}, 30000)

it('reports unsupported scripts without executing requests', async () => {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Scripts', version: '1' },
    servers: [{ url: 'https://example.invalid' }],
    paths: {
      '/ping': { get: { operationId: 'ping', responses: { '200': { description: 'OK' } } } }
    }
  })
  portman.convert()
  const collection = portman.enrich({})
  Object.values(collection.operations)[0].scripts.push({
    runtime: 'postman',
    phase: 'tests',
    code: 'throw new Error()'
  })
  const fetcher = jest.fn()
  const report = await executePortmanCollection(collection, { fetch: fetcher })
  expect(fetcher).not.toHaveBeenCalled()
  expect(report.summary.failed).toBe(1)
  expect(report.requests[0].error).toContain('script')
})
