import { actionPath, executeVariableActions, validateVariableActions } from './variableActions'
import { ScopedVariableStore } from './scopedVariables'
import { Portman } from '../../Portman'
import { requestAt } from '../core/model'
import { executePortmanCollection } from './nativeRunner'

const action = (expression: string, scope = 'runtime', phase = 'after-response') => ({
  type: 'set-variable',
  phase,
  selector: { method: 'jsonq', expression },
  variable: { name: 'token', scope }
})

it('supports bounded property and index selectors without executing code', () => {
  expect(actionPath('res.body.items[0].id', 'after-response')).toEqual(['body', 'items', 0, 'id'])
  expect(actionPath('res.headers["X-Token"]', 'after-response')).toEqual(['headers', 'X-Token'])
  for (const expression of [
    'res.body.constructor',
    'res.body[*]',
    'res.body.fn()',
    'req.url',
    'res.body.__proto__'
  ])
    expect(() => actionPath(expression, 'after-response')).toThrow('Unsupported')
})

it('writes to the requested scope and preserves values when a selector is missing', () => {
  const store = new ScopedVariableStore()
  store.addFolder('0')
  const scope = store.request(['0'])
  const actions = [
    action('res.headers["X-Token"]', 'folder'),
    action('res.body.items[0].id', 'environment')
  ]
  validateVariableActions(actions)
  executeVariableActions(
    actions,
    'after-response',
    {
      res: { headers: { 'x-token': 'abc' }, body: { items: [{ id: 42 }] } }
    },
    scope
  )
  expect(scope.values('folder').token).toBe('abc')
  expect(scope.values('environment').token).toBe(42)
  scope.set('token', 'previous')
  executeVariableActions(
    [action('res.body.missing')],
    'after-response',
    { res: { body: {} } },
    scope
  )
  expect(scope.values().token).toBe('previous')
  expect(() => validateVariableActions([action('res.body.id + 1')])).toThrow('Unsupported')
})

it('runs actions around requests and carries response values forward', async () => {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Actions', version: '1' },
    servers: [{ url: 'https://example.test' }],
    paths: {
      '/login': { get: { operationId: 'login', responses: { '200': { description: 'OK' } } } },
      '/next': { get: { operationId: 'next', responses: { '200': { description: 'OK' } } } }
    }
  })
  portman.convert()
  const collection = portman.enrich({})
  const operations = Object.values(collection.operations)
  const login = requestAt(
    collection.collection,
    operations.find(op => op.source?.operationId === 'login')!.itemPath
  )
  login.runtime ||= {}
  login.runtime.actions = [action('res.body.token') as any]
  const next = requestAt(
    collection.collection,
    operations.find(op => op.source?.operationId === 'next')!.itemPath
  )
  next.runtime ||= {}
  next.runtime.actions = [
    {
      ...action('req.method', 'request', 'before-request'),
      variable: { name: 'method', scope: 'request' }
    } as any
  ]
  next.http!.headers = [{ name: 'X-Token', value: '{{token}}' }]
  const seen: (string | null)[] = []
  const report = await executePortmanCollection(collection, {
    fetch: async (_url, init) => {
      seen.push(new Headers(init?.headers).get('x-token'))
      return new Response('{"token":"abc"}')
    }
  })
  expect(report.requests.map(r => r.outcome)).toEqual(['passed', 'passed'])
  expect(seen).toEqual([null, 'abc'])
})
