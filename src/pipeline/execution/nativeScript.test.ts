import { runNativeScript, runNativeScripts } from './nativeScript'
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
  expect(result.request).toMatchObject({
    url: 'https://example.test/new',
    headers: { authorization: 'Bearer abc' },
    query: []
  })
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
      scripts: [
        {
          type: 'before-request',
          runtime: 'portman',
          code: 'portman.variables.set("count", (portman.variables.get("count") || 0) + 1)'
        }
      ]
    },
    operationScripts: [
      {
        openApiOperationId: 'first',
        scripts: [
          {
            type: 'before-request',
            runtime: 'portman',
            code: 'const r = await portman.sendRequest({url:"https://example.test/token"}); portman.variables.set("token", r.json().token); portman.request.headers.set("X-Token", portman.variables.get("token"));'
          }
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
    operationScripts: [
      {
        openApiOperationId: 'one',
        scripts: [
          {
            type: 'before-request',
            runtime: 'portman',
            code: 'portman.request.headers.set("X-Ready", "yes"); portman.log("ready")'
          }
        ]
      },
      {
        openApiOperationId: 'two',
        scripts: [{ type: 'before-request', runtime: 'portman', code: 'throw new Error("failed")' }]
      }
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
  expect(report.requests[1].error).toContain('Native pre-request script #1 failed')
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
    operationScripts: [
      {
        openApiOperationId: 'items',
        scripts: [
          {
            type: 'before-request',
            runtime: 'portman',
            code: 'portman.request.query[0].value = "changed"'
          }
        ]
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
  expect(url.searchParams.getAll('id')).toEqual(['changed', 'b'])
  expect(url.searchParams.get('api_key')).toBe('secret')
  expect(url.searchParams.has('hidden')).toBe(false)
})

it('runs scripts in one context and resolves untouched templates after the last edit', async () => {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Edits', version: '1' },
    servers: [{ url: 'https://example.test' }],
    paths: {
      '/items': {
        post: {
          operationId: 'items',
          requestBody: {
            content: {
              'application/json': {
                schema: { type: 'object', example: { nested: { value: 'old' } } }
              }
            }
          },
          responses: { '200': { description: 'OK' } }
        }
      }
    }
  })
  portman.convert()
  const collection = portman.enrich({
    globals: {
      collectionPreRequestScripts: ['pm.variables.set("legacy", true)'],
      scripts: [
        {
          type: 'before-request',
          runtime: 'portman',
          code: 'portman.variables.set("value", "first"); portman.request.headers.set("X-Value", "{{value}}"); portman.request.query.push({name:"q",value:"{{value}}"}); portman.request.body.nested.value = "{{value}}";'
        }
      ]
    },
    operationScripts: [
      {
        openApiOperationId: 'items',
        scripts: [
          {
            type: 'before-request',
            runtime: 'portman',
            code: 'if (portman.request.body.nested.value !== "{{value}}") throw Error("missing edit"); portman.variables.set("value", "a&b"); portman.request.query.push({name:"q",value:"second"}); console.log("ready");'
          }
        ]
      }
    ]
  })
  // Legacy Postman scripts are retained for export but cannot run natively.
  const legacy = collection.metadata.globalScripts!.find(s => s.runtime === 'postman')!
  collection.metadata.globalScripts = collection.metadata.globalScripts!.filter(s => s !== legacy)
  const fetcher = jest.fn(async (_url: any, _init?: RequestInit) => new Response('OK'))
  const report = await executePortmanCollection(collection, { fetch: fetcher })
  expect(report.requests[0]).toMatchObject({ outcome: 'passed', scriptLogs: ['ready'] })
  const [url, init] = fetcher.mock.calls[0]
  expect(new URL(String(url)).searchParams.getAll('q')).toEqual(['a&b', 'second'])
  expect(new Headers(init?.headers).get('x-value')).toBe('a&b')
  expect(JSON.parse(String(init?.body))).toEqual({ nested: { value: 'a&b' } })
})

it('reports the failing script index and rejects unsupported phases before sending', async () => {
  const fetcher = jest.fn(async () => new Response('OK'))
  await expect(
    runNativeScripts(
      [script('portman.variables.set("a", 1)'), script('throw Error("broken")')],
      input,
      noRequest
    )
  ).rejects.toThrow('script #2 failed (main request not sent): broken')
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Phases', version: '1' },
    servers: [{ url: 'https://example.test' }],
    paths: { '/one': { get: { operationId: 'one', responses: { '200': { description: 'OK' } } } } }
  })
  portman.convert()
  const collection = portman.enrich({
    globals: {
      scripts: [{ type: 'after-response', runtime: 'portman', code: 'throw Error("unused")' }]
    }
  })
  const report = await executePortmanCollection(collection, { fetch: fetcher })
  expect(report.requests[0].error).toContain('Unsupported Portman script phase: after-response')
  expect(fetcher).not.toHaveBeenCalled()
})

it('keeps URL and query edits visible to subsequent scripts', async () => {
  const result = await runNativeScripts(
    [
      script(
        'portman.request.query.push({name:"keep", value:"yes"}); portman.request.url = "https://example.test/new?x=1&x=2"'
      ),
      script(
        'if (portman.request.url !== "https://example.test/new") throw Error("url"); portman.request.query.push({name:"last",value:"3"})'
      )
    ],
    input,
    noRequest
  )
  expect(result.request.query).toEqual([
    { name: 'keep', value: 'yes' },
    { name: 'x', value: '1' },
    { name: 'x', value: '2' },
    { name: 'last', value: '3' }
  ])
})

it('provides standard URL and crypto globals and observes query edits immediately', async () => {
  const result = await runNativeScripts(
    [
      script(`
      const address = new URL("https://example.test/next?q=one");
      portman.request.url = address.toString();
      if (portman.request.query[0].value !== "one") throw Error("missing query");
      portman.request.query[0].value = "two";
      portman.variables.set("uuid", crypto.randomUUID());
    `),
      script(`
      if (portman.request.query[0].value !== "two") throw Error("lost edit");
      portman.request.headers.set("X-Id", portman.variables.get("uuid"));
    `)
    ],
    input,
    noRequest
  )
  expect(result.changes.uuid).toMatch(/^[a-f0-9-]{36}$/)
  expect(result.request.headers['x-id']).toBe(result.changes.uuid)
  expect(result.request.query).toEqual([{ name: 'q', value: 'two' }])
})

function scriptedRequest(code: string, method = 'POST') {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Request edits', version: '1' },
    servers: [{ url: 'https://example.test' }],
    paths: {
      '/items/{id}': {
        [method.toLowerCase()]: {
          operationId: 'item',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'OK' } }
        }
      }
    }
  })
  portman.convert()
  const collection = portman.enrich({
    globals: { collectionVariables: { id: 'a/b', settings: { enabled: false } } },
    operationScripts: [
      {
        openApiOperationId: 'item',
        scripts: [{ type: 'before-request', runtime: 'portman', code }]
      }
    ]
  })
  const op = Object.values(collection.operations)[0]
  const http = requestAt(collection.collection, op.itemPath).http!
  http.params = [
    { type: 'path', name: 'id', value: '{{id}}' },
    { type: 'query', name: 'existing', value: 'yes' }
  ]
  return { collection, http }
}

it('keeps path encoding when only query parameters change', async () => {
  const { collection } = scriptedRequest(
    'portman.request.query.push({name:"page",value:"2"})',
    'GET'
  )
  const fetcher = jest.fn(async (_url: any) => new Response('OK'))
  const report = await executePortmanCollection(collection, { fetch: fetcher })
  expect(report.requests[0].outcome).toBe('passed')
  expect(String(fetcher.mock.calls[0][0])).toBe(
    'https://example.test/items/a%2Fb?existing=yes&page=2'
  )
})

it('preserves form encoding, repeated names and disabled fields after edits', async () => {
  const { collection, http } = scriptedRequest('portman.request.body[0].value = "new & value"')
  http.body = {
    type: 'form-urlencoded',
    data: [
      { name: 'q', value: 'old' },
      { name: 'q', value: 'second' },
      { name: 'hidden', value: 'no', disabled: true }
    ]
  }
  const fetcher = jest.fn(async (_url: any, _init?: RequestInit) => new Response('OK'))
  const report = await executePortmanCollection(collection, { fetch: fetcher })
  expect(report.requests[0].outcome).toBe('passed')
  const init = fetcher.mock.calls[0][1]!
  expect(new Headers(init.headers).get('content-type')).toBe('application/x-www-form-urlencoded')
  expect(init.body).toBe('q=new+%26+value&q=second')
})

it('keeps the XML content type when replacing the body', async () => {
  const { collection, http } = scriptedRequest('portman.request.body = "<item>new</item>"')
  http.body = { type: 'xml', data: '<item>old</item>' }
  const fetcher = jest.fn(async (_url: any, _init?: RequestInit) => new Response('OK'))
  const report = await executePortmanCollection(collection, { fetch: fetcher })
  expect(report.requests[0].outcome).toBe('passed')
  const init = fetcher.mock.calls[0][1]!
  expect(new Headers(init.headers).get('content-type')).toBe('application/xml')
  expect(init.body).toBe('<item>new</item>')
})

it('retains logs on failure and does not send the main request', async () => {
  const { collection } = scriptedRequest('console.log("before failure"); throw Error("broken")')
  const fetcher = jest.fn(async () => new Response('OK'))
  const report = await executePortmanCollection(collection, { fetch: fetcher })
  expect(report.requests[0]).toMatchObject({
    outcome: 'error',
    scriptLogs: ['before failure'],
    error: expect.stringContaining('broken')
  })
  expect(fetcher).not.toHaveBeenCalled()
})

it('supports standard encoders and immediate header replacement, with explicit variable writes', async () => {
  const { collection } = scriptedRequest(`
    const settings = portman.variables.get("settings");
    settings.enabled = true;
    if (portman.variables.get("settings").enabled) throw Error("not a copy");
    portman.variables.set("settings", settings);
    portman.request.headers = { "x-first": "one" };
    portman.request.headers.set("X-Encoded", btoa(String.fromCharCode(...new TextEncoder().encode("abc"))));
  `)
  const fetcher = jest.fn(async (_url: any, _init?: RequestInit) => new Response('OK'))
  const report = await executePortmanCollection(collection, { fetch: fetcher })
  expect(report.requests[0].outcome).toBe('passed')
  expect(new Headers(fetcher.mock.calls[0][1]?.headers).get('x-encoded')).toBe('YWJj')
})

it('sends pre-serialized JSON strings without double encoding', async () => {
  const { collection, http } = scriptedRequest('portman.request.body = JSON.stringify({a: 2})')
  http.body = { type: 'json', data: '{"a":1}' }
  const fetcher = jest.fn(async (_url: any, _init?: RequestInit) => new Response('OK'))
  const report = await executePortmanCollection(collection, { fetch: fetcher })
  expect(report.requests[0].outcome).toBe('passed')
  expect(fetcher.mock.calls[0][1]?.body).toBe('{"a":2}')
})

it('allows repeated HTTP calls with large variables below the per-message limit', async () => {
  const send = jest.fn(noRequest)
  const result = await runNativeScript(
    script(`
    portman.variables.set("large", "x".repeat(200000));
    for (let i = 0; i < 10; i++) await portman.sendRequest({url: "https://example.test"});
  `),
    input,
    send
  )
  expect(send).toHaveBeenCalledTimes(10)
  expect(result.changes.large).toHaveLength(200000)
})

it('limits individual messages and logs independently', async () => {
  await expect(
    runNativeScript(script('portman.variables.set("big", "x".repeat(1100000))'), input, noRequest)
  ).rejects.toThrow('message exceeds 1 MiB limit')
  const result = await runNativeScript(
    script('console.log("é".repeat(66000)); console.log("ignored")'),
    input,
    noRequest
  )
  expect(result.logs).toHaveLength(1)
  expect(result.logs[0]).toMatch(/\[truncated\]$/)
  expect(Buffer.byteLength(result.logs[0], 'utf8')).toBeLessThanOrEqual(64 * 1024)
})

it('logs errors and circular objects without throwing', async () => {
  const result = await runNativeScript(
    script(`
    const circular = {}; circular.self = circular;
    console.log(new Error("broken"));
    console.log(circular);
  `),
    input,
    noRequest
  )
  expect(result.logs[0]).toContain('broken')
  expect(result.logs[1]).toContain('Circular')
})

it('resolves nested values for signing the outgoing body', async () => {
  const { createHmac } = await import('crypto')
  const { collection, http } = scriptedRequest(`
    portman.variables.set("host", "https://example.test");
    portman.variables.set("user", "Alice");
    const body = portman.variables.resolve(portman.request.body);
    const url = portman.variables.resolve(portman.request.url);
    const signature = await crypto.subtle.sign("HMAC",
      await crypto.subtle.importKey("raw", new TextEncoder().encode("secret"), {name:"HMAC",hash:"SHA-256"}, false, ["sign"]),
      new TextEncoder().encode(url + JSON.stringify(body)));
    portman.request.body = body;
    portman.request.headers.set("X-Signature", Array.from(new Uint8Array(signature), b => b.toString(16).padStart(2, "0")).join(""));
  `)
  http.url = '{{host}}/signed'
  http.params = []
  http.body = { type: 'json', data: '{"u":"{{user}}","nested":["{{user}}"]}' }
  const fetcher = jest.fn(async (_url: any, _init?: RequestInit) => new Response('OK'))
  const report = await executePortmanCollection(collection, { fetch: fetcher })
  expect(report.requests[0].outcome).toBe('passed')
  const [url, init] = fetcher.mock.calls[0]
  expect(String(url)).toBe('https://example.test/signed')
  expect(init?.body).toBe('{"u":"Alice","nested":["Alice"]}')
  const signature = createHmac('sha256', 'secret')
    .update(String(url) + init?.body)
    .digest('hex')
  expect(new Headers(init?.headers).get('x-signature')).toBe(signature)
})

it('reports unresolved and circular values during explicit resolution', async () => {
  await expect(
    runNativeScript(script('portman.variables.resolve("{{missing}}")'), input, noRequest)
  ).rejects.toThrow('Unresolved variable: missing')
  await expect(
    runNativeScript(
      script('const x = {}; x.self = x; portman.variables.resolve(x)'),
      input,
      noRequest
    )
  ).rejects.toThrow('Cannot resolve a circular value')
})

it('resolves raw JSON template values without turning numbers into strings', async () => {
  const { collection, http } = scriptedRequest(`
    portman.variables.set("count", 3);
    portman.variables.set("enabled", true);
    portman.variables.set("details", { id: 7 });
    const body = portman.variables.resolve(portman.request.body);
    if (typeof body.count !== "number" || body.enabled !== true || body.details.id !== 7)
      throw Error("raw JSON types were lost");
    if (body.label !== "3") throw Error("quoted template changed type");
    portman.request.body = body;
  `)
  http.body = {
    type: 'json',
    data: '{"count":"{{{count}}}","enabled":"{{{enabled}}}","details":"{{{details}}}","label":"{{count}}"}'
  }
  const fetcher = jest.fn(async (_url: any, _init?: RequestInit) => new Response('OK'))
  const report = await executePortmanCollection(collection, { fetch: fetcher })
  expect(report.requests[0].outcome).toBe('passed')
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({
    count: 3,
    enabled: true,
    details: { id: 7 },
    label: '3'
  })
})

it('resolves raw JSON text and rejects invalid raw values', async () => {
  const result = await runNativeScript(
    script(`
    portman.variables.set("n", 3);
    portman.variables.set("text", "not-json");
    portman.variables.set("json", portman.variables.resolve('{"n":"{{{n}}}"}'));
    try { portman.variables.resolve("{{{text}}}"); }
    catch (error) { portman.variables.set("error", error.message); }
  `),
    input,
    noRequest
  )
  expect(result.changes.json).toBe('{"n":3}')
  expect(result.changes.error).toContain('Raw JSON variable is not valid JSON: text')
})

it.each([
  {
    label: 'formatted JSON without templates',
    data: '{\n  "a": 1,\n  "b": "x"\n}',
    expected: '{"a":1,"b":"x"}'
  },
  { label: 'unquoted JSON templates', data: '{"n": {{count}}}', expected: '{"n": 3}' }
])('signs the exact bytes sent for $label', async ({ data, expected }) => {
  const { createHmac } = await import('crypto')
  const { collection, http } = scriptedRequest(`
    portman.variables.set("count", 3);
    const resolved = portman.variables.resolve(portman.request.body);
    const body = typeof resolved === "string" ? resolved : JSON.stringify(resolved);
    portman.request.body = body;
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("secret"),
      {name:"HMAC",hash:"SHA-256"}, false, ["sign"]);
    const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
    portman.request.headers.set("X-Signature", Array.from(new Uint8Array(signature),
      b => b.toString(16).padStart(2, "0")).join(""));
  `)
  http.body = { type: 'json', data }
  const fetcher = jest.fn(async (_url: any, _init?: RequestInit) => new Response('OK'))
  const report = await executePortmanCollection(collection, { fetch: fetcher })
  expect(report.requests[0].outcome).toBe('passed')
  const init = fetcher.mock.calls[0][1]!
  expect(init.body).toBe(expected)
  const signature = createHmac('sha256', 'secret').update(String(init.body)).digest('hex')
  expect(new Headers(init.headers).get('x-signature')).toBe(signature)
})

it('continues sending the main request after logs are truncated', async () => {
  const { collection } = scriptedRequest(
    'console.log("x".repeat(100000)); portman.request.headers.set("X-Ready", "yes")'
  )
  const fetcher = jest.fn(async () => new Response('OK'))
  const report = await executePortmanCollection(collection, { fetch: fetcher })
  expect(report.requests[0].outcome).toBe('passed')
  expect(report.requests[0].scriptLogs?.[0]).toEqual(expect.stringContaining('[truncated]'))
  expect(fetcher).toHaveBeenCalledTimes(1)
})
