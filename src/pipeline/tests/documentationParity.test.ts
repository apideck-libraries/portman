import { Portman } from '../../Portman'
import { validateOpenCollection } from '../input/openapi'

it('preserves collection and parameter documentation and readable generated examples', () => {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: {
      title: 'Docs',
      version: '1.2.3',
      description: 'API description',
      contact: { email: 'help@example.com' }
    },
    paths: {
      '/users/{id}': {
        post: {
          operationId: 'update',
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              description: 'User ID',
              schema: { type: 'string' }
            },
            {
              name: 'filter',
              in: 'query',
              description: 'Filter results',
              schema: { type: 'string' }
            },
            {
              name: 'X-App',
              in: 'header',
              required: true,
              description: 'Application',
              schema: { type: 'string' }
            }
          ],
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['name'],
                  properties: {
                    owner_id: { type: 'string' },
                    name: { type: 'string' }
                  }
                }
              }
            }
          },
          responses: { '200': { description: 'OK' } }
        }
      }
    }
  })
  portman.convert()
  portman.enrich({
    tests: { contractTests: [{ openApiOperationId: 'update', statusSuccess: { enabled: true } }] }
  })
  validateOpenCollection(portman.export({ format: 'opencollection' }).data as any)
  const data = portman.export({ format: 'postman' }).data as any
  expect(data.info.version.string).toBe('1.2.3')
  expect(data.info.description.content).toContain('API description')
  let item = data.item[0]
  while (item.item) item = item.item[0]
  expect(item.request.url.variable[0].description.content).toBe('(Required) User ID')
  expect(item.request.url.query[0].description.content).toBe('Filter results')
  expect(item.request.header.find((h: any) => h.key === 'X-App').description.content).toBe(
    '(Required) Application'
  )
  expect(Object.keys(JSON.parse(item.request.body.raw))[0]).toBe('name')
  expect(item.event[0].script.exec.join('\n')).toContain(
    '// [POST]::/users/:id - Status code is 2xx'
  )
})
