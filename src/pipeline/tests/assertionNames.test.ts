import { Portman } from '../../Portman'
import { inferTestType, parseAssertionTitle } from '../../application/newman/jsonReport'

function createPortman(): Portman {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Leads', version: '1' },
    servers: [{ url: 'https://api.example.com' }],
    paths: {
      '/crm/leads/{id}': {
        get: {
          operationId: 'getLead',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string', example: '42' } }
          ],
          responses: {
            '200': {
              description: 'OK',
              headers: { 'X-Request-Id': { required: true, schema: { type: 'string' } } },
              content: {
                'application/json': {
                  schema: { type: 'object', properties: { id: { type: 'integer' } } }
                }
              }
            }
          }
        }
      }
    }
  })
  portman.convert()
  return portman
}

it('uses legacy titles in structured assertions and both runtime exports', async () => {
  const portman = createPortman()
  const collection = portman.enrich({
    tests: {
      contractTests: [
        {
          openApiOperationId: 'getLead',
          statusSuccess: { enabled: true },
          statusCode: { enabled: true, code: 200 },
          responseTime: { enabled: true, maxMs: 300 },
          contentType: { enabled: true },
          jsonBody: { enabled: true },
          schemaValidation: { enabled: true },
          headersPresent: { enabled: true }
        }
      ]
    }
  })
  const names = Object.values(collection.operations)[0].assertions.map(a => a.name)
  const prefix = '[GET]::/crm/leads/:id - '
  expect(names).toEqual(
    [
      'Status code is 2xx',
      'Response status code is 200',
      'Response time is less than 300ms',
      'Content-Type is application/json',
      'Response has JSON Body',
      'Schema is valid',
      'Response header X-Request-Id is present'
    ].map(name => prefix + name)
  )
  expect(parseAssertionTitle(names[0])).toEqual({
    method: 'GET',
    path: '/crm/leads/:id',
    check: 'Status code is 2xx'
  })
  expect(names.map(name => inferTestType(name))).toEqual([
    'statusSuccess',
    'statusCode',
    'responseTime',
    'contentType',
    'jsonBody',
    'schemaValidation',
    'headersPresent'
  ])
  expect(JSON.stringify(portman.export({ format: 'postman' }).data)).toContain(
    '[GET]::/crm/leads/:id - Status code is 2xx'
  )
  expect(JSON.stringify(portman.export({ format: 'opencollection' }).data)).toContain(
    '[GET]::/crm/leads/:id - Schema is valid'
  )
  const report = await portman.execute({
    fetch: (async () =>
      new Response('{"id":42}', {
        status: 200,
        headers: { 'content-type': 'application/json', 'x-request-id': 'abc' }
      })) as typeof fetch
  })
  expect(report.requests[0].assertions.map(a => a.name)).toEqual(names)
})

it('honors the configured separator and formats content checks like legacy titles', () => {
  const portman = createPortman()
  const collection = portman.enrich({
    globals: { separatorSymbol: '==' },
    tests: {
      contractTests: [{ openApiOperationId: 'getLead', statusSuccess: { enabled: true } }],
      contentTests: [
        {
          openApiOperationId: 'getLead',
          responseBodyTests: [{ key: 'name', value: 'Alice', contains: 'Ali', minLength: 2 }],
          responseHeaderTests: [{ key: 'X-Request-Id', notExist: true }]
        }
      ]
    }
  })
  expect(Object.values(collection.operations)[0].assertions.map(a => a.name)).toEqual([
    '[GET]==/crm/leads/:id - Status code is 2xx',
    "[GET]==/crm/leads/:id - Content check if 'name' exists",
    "[GET]==/crm/leads/:id - Content check if value for 'name' matches 'Alice'",
    "[GET]==/crm/leads/:id - Content check if value for 'name' contains 'Ali'",
    "[GET]==/crm/leads/:id - Content check if value of 'name' has a minimum length of '2'",
    '[GET]==/crm/leads/:id - Response header X-Request-Id does not exists'
  ])
})
