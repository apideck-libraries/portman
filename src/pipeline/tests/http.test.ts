import { Portman } from '../../Portman'
import { CompatibilityError } from '../generators/shared/render'

function portmanWithRequest(): Portman {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'HTTP examples', version: '1' },
    servers: [{ url: 'https://api.example.com' }],
    paths: {
      '/users/{id}': {
        get: {
          operationId: 'getUser',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string', example: '42' } },
            { name: 'limit', in: 'query', required: true, schema: { type: 'integer', example: 10 } }
          ],
          responses: { '200': { description: 'OK' } }
        }
      }
    }
  })
  portman.convert()
  portman.enrich({})
  return portman
}

it('exports portable HTTP requests and reports unsupported tests', () => {
  const portman = portmanWithRequest()
  const result = portman.export({ format: 'http' })
  expect(result.data).toContain('@baseUrl = https://api.example.com')
  expect(result.data).toContain('GET {{baseUrl}}/users/42?limit=10')
  portman.enrich({
    tests: { contractTests: [{ openApiOperationId: 'getUser', statusSuccess: { enabled: true } }] }
  })
  expect(() => portman.export({ format: 'http', compatibility: 'strict' })).toThrow(
    CompatibilityError
  )
  expect(() => portman.export({ format: 'http', compatibility: 'strict' })).toThrow(
    '--compatibility warn'
  )
  const warned = portman.export({ format: 'http' })
  expect(warned.report.omittedAssertions).toHaveLength(1)
  expect(warned.report.issues).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ severity: 'warning', capability: 'assertion' })
    ])
  )
})

it('renders request bodies, authentication and special path parameter names', () => {
  const portman = portmanWithRequest()
  const collection = portman.getOpenCollection()!
  const findRequest = (items: any[]): any => {
    for (const item of items) {
      if (item.http) return item
      if (item.items) {
        const found = findRequest(item.items)
        if (found) return found
      }
    }
  }
  const item = findRequest(collection.items || [])
  item.http.url = '{{baseUrl}}/users/:user.id'
  item.http.params = [
    { name: 'user.id', type: 'path', value: 'a/b' },
    { name: 'search', type: 'query', value: '{{term}}' },
    { name: 'ignored', type: 'query', value: 'x', disabled: true }
  ]
  item.http.method = 'POST'
  item.http.auth = { type: 'bearer', token: '{{token}}' }
  item.http.body = { type: 'json', data: '{"id":42}' }
  portman.loadOpenCollection(collection)
  portman.enrich({})
  const text = portman.export({ format: 'http' }).data as string
  expect(text).toContain('POST {{baseUrl}}/users/a%2Fb?search={{term}}')
  expect(text).toContain('Authorization: Bearer {{token}}')
  expect(text).toContain('Content-Type: application/json')
  expect(text).toContain('{"id":42}')
  expect(text).not.toContain('ignored=')
})

it('preserves variables and encodes malformed braces in query values', () => {
  const portman = new Portman()
  const malformed = 'prefix' + '{'.repeat(20000)
  portman.loadOpenCollection({
    opencollection: '1.0.0',
    info: { name: 'Braces' },
    items: [
      {
        info: { name: 'Get', type: 'http' },
        http: {
          method: 'GET',
          url: 'https://api.example.com/items',
          params: [
            { name: 'valid', type: 'query', value: 'before {{term}} after' },
            { name: 'invalid', type: 'query', value: malformed }
          ]
        }
      }
    ]
  })
  portman.enrich({})
  const output = portman.export({ format: 'http' }).data as string
  expect(output).toContain('valid=before%20{{term}}%20after')
  expect(output).toContain('invalid=' + encodeURIComponent(malformed))
})
