import type {
  OpenApiDocument,
  PortmanCollection,
  PortmanOperation
} from '../../pipeline/core/model'
import { requestAt } from '../../pipeline/core/model'
import type { HttpDetails } from '../../pipeline/core/openCollectionTypes'

export const fixtureDocument: OpenApiDocument = {
  openapi: '3.0.3',
  info: { title: 'Fixture', version: '1' },
  paths: {
    '/users/{id}': {
      post: {
        operationId: 'updateUser',
        tags: ['Users'],
        requestBody: {
          content: {
            'application/json': { schema: { type: 'object' }, example: { name: 'Alice' } }
          }
        },
        responses: {
          '200': {
            description: 'OK',
            headers: { 'X-Id': { required: true, schema: { type: 'string' } } },
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['id'],
                  properties: { id: { type: 'integer' } }
                }
              }
            }
          }
        }
      }
    }
  }
}

export function enrichmentFixture(): {
  collection: PortmanCollection
  op: PortmanOperation
  http: HttpDetails
} {
  const op: PortmanOperation = {
    requestId: 'req_1',
    itemPath: [0],
    source: { operationId: 'updateUser', method: 'POST', path: '/users/{id}' },
    assertions: [],
    variableAssignments: [],
    scripts: []
  }
  const collection = {
    collection: {
      info: { name: 'Fixture', type: 'collection' },
      items: [
        {
          info: { name: 'Update user', type: 'http' },
          http: {
            method: 'POST',
            url: '{{baseUrl}}/users/:id',
            headers: [{ name: 'X-Test', value: 'old' }],
            params: [
              { type: 'path', name: 'id', value: '42' },
              { type: 'query', name: 'limit', value: '1' }
            ],
            body: { type: 'json', data: '{"name":"Alice","id":42}' }
          }
        }
      ]
    },
    metadata: { name: 'Fixture' },
    operations: { [op.requestId]: op }
  } as unknown as PortmanCollection
  const http = requestAt(collection.collection, op.itemPath).http!
  return { collection, op, http }
}
