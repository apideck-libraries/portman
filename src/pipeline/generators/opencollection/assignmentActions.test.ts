import { assignmentActions } from './assignmentActions'
import type { PortmanOperation } from '../../core/model'
import { Portman } from '../../../Portman'
import { executePortmanCollection } from '../../execution/nativeRunner'
import { requestAt } from '../../core/model'

const operation = (): PortmanOperation => ({
  requestId: 'one',
  itemPath: [0],
  assertions: [],
  scripts: [],
  variableAssignments: [
    { name: 'id', source: 'response.body', path: 'data.items[0].id' },
    { name: 'location', source: 'response.header', path: 'Location' }
  ]
})

it('maps simple response assignments to actions only when semantics permit', () => {
  const op = operation()
  expect(assignmentActions(op, false, false)).toEqual([
    {
      type: 'set-variable',
      phase: 'after-response',
      selector: { method: 'jsonq', expression: 'res.body["data"]["items"][0]["id"]' },
      variable: { name: 'id', scope: 'runtime' }
    },
    {
      type: 'set-variable',
      phase: 'after-response',
      selector: { method: 'jsonq', expression: 'res.headers["location"]' },
      variable: { name: 'location', scope: 'runtime' }
    }
  ])
  expect(assignmentActions(op, true, false)).toBeUndefined()
  expect(assignmentActions(op, false, true)).toBeUndefined()
  op.assertions = [{ type: 'body', name: 'id', path: 'id', check: { equals: '{{id}}' } }]
  expect(assignmentActions(op, false, false)).toBeUndefined()
  op.assertions = []
  op.variableAssignments.push({ name: 'request', source: 'request.body', path: 'id' })
  expect(assignmentActions(op, false, false)).toBeUndefined()
})

it('round trips exported actions through the native runner', async () => {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Actions', version: '1' },
    servers: [{ url: 'https://example.test' }],
    paths: {
      '/one': { get: { operationId: 'one', responses: { '200': { description: 'OK' } } } },
      '/two': { get: { operationId: 'two', responses: { '200': { description: 'OK' } } } }
    }
  })
  portman.convert()
  const model = portman.enrich({
    assignVariables: [
      {
        openApiOperationId: 'one',
        collectionVariables: [
          { name: 'id', responseBodyProp: 'data.id' },
          { name: 'location', responseHeaderProp: 'Location' }
        ]
      }
    ]
  })
  const output = portman.export({ format: 'opencollection', logAssignVariables: false })
    .data as typeof model.collection
  const ops = Object.values(model.operations)
  const first = requestAt(output, ops.find(op => op.source?.operationId === 'one')!.itemPath)
  expect(first.runtime?.actions).toHaveLength(2)
  expect(first.runtime?.scripts || []).toHaveLength(0)
  const second = requestAt(output, ops.find(op => op.source?.operationId === 'two')!.itemPath)
  second.http!.headers = [
    { name: 'X-Id', value: '{{id}}' },
    { name: 'X-Location', value: '{{location}}' }
  ]
  const loaded = new Portman()
  loaded.loadOpenCollection(output)
  const seen: (string | null)[][] = []
  const report = await executePortmanCollection(loaded.enrich({}), {
    fetch: async (_url, init) => {
      const headers = new Headers(init?.headers)
      seen.push([headers.get('x-id'), headers.get('x-location')])
      return new Response('{"data":{"id":42}}', { headers: { Location: '/items/42' } })
    }
  })
  expect(report.requests.map(r => r.outcome)).toEqual(['passed', 'passed'])
  expect(seen).toEqual([
    [null, null],
    ['42', '/items/42']
  ])
})
