import { runNativeScript } from './nativeScript'
import type { NativeScriptContext } from './nativeScript'
import type { RuntimeScript } from '../core/model'
import { requestAt } from '../core/model'
import { Portman } from '../../Portman'
import { executePortmanCollection } from './nativeRunner'

const script = (code: string): RuntimeScript => ({
  runtime: 'portman',
  phase: 'before-request',
  code
})
const input: NativeScriptContext = {
  variables: { baseUrl: 'https://example.test', count: 2 },
  environment: { stage: 'test' },
  request: { url: 'https://example.test/users', method: 'GET', headers: {} }
}
const noRequest = async () => ({ status: 200, headers: {}, text: '{}' })

it('supports typed variables, request edits, logs and controlled HTTP calls', async () => {
  const send = jest.fn(async () => ({
    status: 200,
    headers: {},
    text: '{"token":"abc"}'
  }))
  const result = await runNativeScript(
    script(`
    const response = await portman.sendRequest({ method: "POST", url: "{{baseUrl}}/token" });
    portman.variables.set("token", response.json().token);
    portman.variables.set("next", portman.variables.get("count") + 1);
    portman.request.headers.set("Authorization", "Bearer " + portman.variables.get("token"));
    portman.request.headers.remove("X-Old");
    portman.request.url = "https://example.test/new";
    portman.log(portman.env.get("stage"));
  `),
    input,
    send
  )
  expect(send).toHaveBeenCalledWith(
    { method: 'POST', url: '{{baseUrl}}/token' },
    expect.objectContaining({ count: 2 })
  )
  expect(result.changes).toEqual({ token: 'abc', next: 3 })
  expect(result.patches).toEqual([
    { kind: 'header', name: 'authorization', value: 'Bearer abc' },
    { kind: 'header', name: 'x-old', value: null },
    { kind: 'url', value: 'https://example.test/new' }
  ])
  expect(result.logs).toEqual(['test'])
})

it('isolates host globals and reports errors and timeouts', async () => {
  const result = await runNativeScript(
    script(`
    portman.variables.set("globals", [typeof process, typeof require, typeof Buffer]);
  `),
    input,
    noRequest
  )
  expect(result.changes.globals).toEqual(['undefined', 'undefined', 'undefined'])
  await expect(
    runNativeScript(script('throw new Error("broken")'), input, noRequest)
  ).rejects.toThrow('broken')
  await expect(runNativeScript(script('while (true) {}'), input, noRequest, 200)).rejects.toThrow(
    /timed out/
  )
}, 10000)

it('propagates HTTP errors and limits script requests', async () => {
  await expect(
    runNativeScript(script('await portman.sendRequest({url:"x"})'), input, async () => {
      throw new Error('connection refused')
    })
  ).rejects.toThrow('connection refused')
  await expect(
    runNativeScript(
      script('for (let i=0; i<11; i++) await portman.sendRequest({url:"https://example.test"})'),
      input,
      noRequest
    )
  ).rejects.toThrow('request limit exceeded')
})

it('runs collection then request scripts before resolving the request and carries values forward', async () => {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Scripts', version: '1' },
    servers: [{ url: 'https://example.test' }],
    paths: {
      '/first': { get: { operationId: 'first', responses: { '200': { description: 'OK' } } } },
      '/second': { get: { operationId: 'second', responses: { '200': { description: 'OK' } } } }
    }
  })
  portman.convert()
  const collection = portman.enrich({
    globals: {
      collectionPortmanPreRequestScripts: [
        'portman.variables.set("count", (portman.variables.get("count") || 0) + 1)'
      ]
    },
    operationPreRequestScripts: [
      {
        openApiOperationId: 'first',
        runtime: 'portman',
        scripts: [
          'const r = await portman.sendRequest({url:"https://example.test/token"}); portman.variables.set("token", r.json().token); portman.request.headers.set("X-Token", portman.variables.get("token"));'
        ]
      }
    ]
  })
  const seen: { url: string; token: string | null }[] = []
  const fetcher: typeof fetch = async (url, init) => {
    seen.push({ url: String(url), token: new Headers(init?.headers).get('x-token') })
    return new Response('{"token":"abc"}', { status: 200 })
  }
  const report = await executePortmanCollection(collection, { fetch: fetcher })
  expect(report.requests.map(r => r.outcome)).toEqual(['passed', 'passed'])
  expect(seen).toEqual([
    { url: 'https://example.test/token', token: null },
    { url: 'https://example.test/first', token: 'abc' },
    { url: 'https://example.test/second', token: null }
  ])
  for (const format of ['postman', 'bruno-json', 'opencollection', 'http']) {
    const result = portman.export({ format })
    expect(result.report.issues.some(issue => issue.capability === 'custom-script')).toBe(true)
    expect(JSON.stringify(result.data)).not.toContain('portman.variables.set')
  }
})

it('replaces unresolved request templates before interpolation and reports script failures', async () => {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Overrides', version: '1' },
    servers: [{ url: 'https://example.test' }],
    paths: {
      '/one': { get: { operationId: 'one', responses: { '200': { description: 'OK' } } } },
      '/two': { get: { operationId: 'two', responses: { '200': { description: 'OK' } } } }
    }
  })
  portman.convert()
  const collection = portman.enrich({
    operationPreRequestScripts: [
      {
        openApiOperationId: 'one',
        runtime: 'portman',
        scripts: ['portman.request.headers.set("X-Ready", "yes"); portman.log("ready")']
      },
      { openApiOperationId: 'two', runtime: 'portman', scripts: ['throw new Error("failed")'] }
    ]
  })
  const first = Object.values(collection.operations).find(op => op.source?.operationId === 'one')!
  const item = requestAt(collection.collection, first.itemPath)
  item.http!.headers = [{ name: 'X-Ready', value: '{{missing}}' }]
  const fetcher = jest.fn(async (_url: any, init?: RequestInit) => {
    expect(new Headers(init?.headers).get('x-ready')).toBe('yes')
    return new Response('OK')
  })
  const report = await executePortmanCollection(collection, { fetch: fetcher })
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(report.requests[0].scriptLogs).toEqual(['ready'])
  expect(report.requests[1].error).toContain('failed')
  expect(report.requests[1].error).toContain('Native pre-request script: failed')
})

it('exposes query parameters and query authentication in the script request URL', async () => {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Query', version: '1' },
    servers: [{ url: 'https://example.test' }],
    paths: {
      '/items': { get: { operationId: 'items', responses: { '200': { description: 'OK' } } } }
    }
  })
  portman.convert()
  const collection = portman.enrich({
    operationPreRequestScripts: [
      {
        openApiOperationId: 'items',
        runtime: 'portman',
        scripts: ['portman.request.url = portman.request.url']
      }
    ]
  })
  const op = Object.values(collection.operations)[0]
  const http = requestAt(collection.collection, op.itemPath).http!
  http.params = [
    { type: 'query', name: 'id', value: 'a' },
    { type: 'query', name: 'id', value: 'b' },
    { type: 'query', name: 'hidden', value: 'no', disabled: true }
  ]
  http.auth = { type: 'apikey', key: 'api_key', value: 'secret', placement: 'query' }
  const fetcher = jest.fn(async (_url: any, _init?: RequestInit) => new Response('OK'))
  const report = await executePortmanCollection(collection, { fetch: fetcher })
  expect(report.requests[0].outcome).toBe('passed')
  const url = new URL(String(fetcher.mock.calls[0][0]))
  expect(url.searchParams.getAll('id')).toEqual(['a', 'b'])
  expect(url.searchParams.get('api_key')).toBe('secret')
  expect(url.searchParams.has('hidden')).toBe(false)
})
