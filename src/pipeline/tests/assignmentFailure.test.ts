import { Portman } from '../../Portman'

it.each([
  { status: 502, body: '<html>Bad Gateway</html>' },
  { status: 204, body: null }
])('continues native assignments after a $status non-JSON response', async ({ status, body }) => {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Assignments', version: '1' },
    servers: [{ url: 'https://example.com' }],
    paths: {
      '/first': { get: { operationId: 'first', responses: { '200': { description: 'OK' } } } },
      '/second': {
        get: {
          operationId: 'second',
          parameters: [
            {
              name: 'location',
              in: 'query',
              required: true,
              schema: { type: 'string', example: '{{location}}' }
            }
          ],
          responses: { '200': { description: 'OK' } }
        }
      }
    }
  })
  portman.convert()
  portman.enrich({
    assignVariables: [
      {
        openApiOperationId: 'first',
        collectionVariables: [
          { name: 'missing', responseBodyProp: 'data.id' },
          { name: 'root', responseBodyProp: '.' },
          { name: 'location', responseHeaderProp: 'Operation-Location' }
        ]
      }
    ]
  })
  const fetcher = jest
    .fn()
    .mockResolvedValueOnce(
      new Response(body, { status, headers: { 'Operation-Location': '/next' } })
    )
    .mockResolvedValueOnce(new Response('{}', { status: 200 }))
  const report = await portman.execute({ fetch: fetcher })
  expect(report.summary.passed).toBe(2)
  expect(String(fetcher.mock.calls[1][0])).toContain('location=%2Fnext')
})

it('honors the assignment logging option in exports', () => {
  const portman = new Portman({ logAssignVariables: false })
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Logging', version: '1' },
    paths: {
      '/ping': { get: { operationId: 'ping', responses: { '200': { description: 'OK' } } } }
    }
  })
  portman.convert()
  portman.enrich({
    assignVariables: [
      { openApiOperationId: 'ping', collectionVariables: [{ name: 'id', responseBodyProp: 'id' }] }
    ]
  })
  const quiet = JSON.stringify(portman.export({ format: 'postman' }).data)
  const verbose = JSON.stringify(
    portman.export({ format: 'postman', logAssignVariables: true }).data
  )
  expect(quiet).not.toContain('console.log')
  expect(verbose).toContain('console.log')
})
