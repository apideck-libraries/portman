import fs from '../../utils/filesystem'
import os from 'os'
import path from 'path'
import { Collection } from 'postman-collection'
import { Portman } from '../../Portman'
import { evaluateAssertion } from '../execution/nativeAssertions'
import { renderAssertion } from '../generators/shared/render'

const spec = {
  openapi: '3.0.3',
  info: { title: 'Replacements', version: '1' },
  servers: [{ url: 'https://old.example' }],
  security: [{ bearerAuth: [] }],
  components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } } },
  paths: {
    '/ping': { get: { operationId: 'ping', responses: { '200': { description: 'OK' } } } }
  }
}

function pipeline(globals: any) {
  const portman = new Portman()
  portman.loadOpenApi(spec as any)
  portman.convert()
  portman.enrich({ globals })
  return portman
}

function requestValues(raw: any) {
  const collection = new Collection(raw)
  const item = collection.items.all()[0] as any
  let request = item
  if (item.items) request = item.items.all()[0]
  const auth = request.getAuth() || collection.auth
  const token = auth?.parameters?.().find((entry: any) => entry.key === 'token')?.value
  const baseUrl =
    collection.variables?.get('baseUrl') ||
    raw.variable?.find((v: any) => v.key === 'baseUrl')?.value
  return { token, baseUrl }
}

it.each([
  {
    valueReplacements: { bearerToken: '{{myToken}}', 'https://old.example': 'https://new.example' }
  },
  { keyValueReplacements: { bearerToken: '{{myToken}}', baseUrl: 'https://new.example' } }
])(
  'matches legacy auth and base URL replacements for %j',
  async globals => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-replacement-'))
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
    try {
      await fs.writeJson(path.join(dir, 'spec.json'), spec)
      await fs.writeJson(path.join(dir, 'config.json'), { globals })
      const legacy = new Portman({
        oaLocal: path.join(dir, 'spec.json'),
        portmanConfigPath: path.join(dir, 'config.json'),
        postmanConfigPath: path.resolve('postman-config.default.json'),
        output: path.join(dir, 'legacy.json'),
        runNewman: false,
        syncPostman: false,
        includeTests: false
      })
      await legacy.run()
      const old = requestValues(await fs.readJson(path.join(dir, 'legacy.json')))
      const next = requestValues(pipeline(globals).export({ format: 'postman' }).data)
      expect(old.baseUrl).toBe('https://new.example')
      if ('valueReplacements' in globals) expect(next).toEqual(old)
      else {
        // Legacy does not replace auth keys through keyValueReplacements.
        expect(old.token).toBe('{{bearerToken}}')
        expect(next).toEqual({ ...old, token: '{{myToken}}' })
      }
    } finally {
      log.mockRestore()
      await fs.remove(dir)
    }
  },
  120000
)

it('applies raw replacements before Portman replacements in every output and execution', async () => {
  const portman = pipeline({
    rawReplacements: [{ searchFor: 'old.example', replaceWith: 'middle.example' }],
    portmanReplacements: [{ searchFor: 'middle.example', replaceWith: 'new.example' }]
  })
  for (const format of ['postman', 'opencollection', 'http', 'bruno']) {
    const data = portman.export({ format }).data
    const text = typeof data === 'string' ? data : JSON.stringify(data)
    expect(text).toContain('new.example')
    expect(text).not.toContain('middle.example')
  }
  const fetcher = jest.fn(async (_url: any) => new Response('{}', { status: 200 }))
  const report = await portman.execute({
    fetch: fetcher as typeof fetch,
    variables: { bearerToken: 'test' }
  })
  expect(report.summary.failed).toBe(0)
  expect(String(fetcher.mock.calls[0]?.[0])).toContain('new.example')
})

it('sends the replacement root body in exports and native execution', async () => {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Root overwrite', version: '1' },
    servers: [{ url: 'https://api.example.com' }],
    paths: {
      '/items': {
        post: {
          operationId: 'createItem',
          requestBody: {
            content: {
              'application/json': {
                schema: { type: 'object' },
                example: { id: 1, name: 'Alice' }
              }
            }
          },
          responses: { '200': { description: 'OK' } }
        }
      }
    }
  } as any)
  portman.convert()
  portman.enrich({
    overwrites: [
      {
        openApiOperationId: 'createItem',
        overwriteRequestBody: [{ key: '.', value: { name: 'Bob' } }]
      }
    ]
  })
  const exported = new Collection(portman.export({ format: 'postman' }).data as any)
  const item = exported.items.all()[0] as any
  const request = item.items ? item.items.all()[0].request : item.request
  expect(JSON.parse(request.body.raw)).toEqual({ name: 'Bob' })
  const fetcher = jest.fn(async (_url: any, _init: any) => new Response('{}', { status: 200 }))
  const report = await portman.execute({ fetch: fetcher as typeof fetch })
  expect(report.summary.failed).toBe(0)
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ name: 'Bob' })
})

it('compares numeric native responses against numeric variable values', () => {
  const response = { status: 200, elapsedMs: 1, headers: {}, body: { n: 3 }, text: '{"n":3}' }
  for (const check of [{ equals: '{{n}}' }, { oneOf: ['{{n}}'] }]) {
    expect(
      evaluateAssertion({ type: 'body', name: 'number', path: 'n', check }, response, { n: '3' })
        .passed
    ).toBe(true)
    expect(
      evaluateAssertion({ type: 'body', name: 'number', path: 'n', check }, response, { n: '4' })
        .passed
    ).toBe(false)
  }
})

it('falls back to Bruno collection and environment variables and skips absent bodies with a warning', () => {
  const script = renderAssertion(
    { type: 'body', name: 'name', path: 'name', check: { equals: '{{expected}}' } },
    'bruno'
  )
  expect(script).toContain('bru.getCollectionVar("expected")')
  expect(script).toContain('bru.getEnvVar("expected")')
  const portman = new Portman()
  portman.loadOpenApi(spec as any)
  portman.convert()
  portman.enrich({
    overwrites: [{ openApiOperationId: 'ping', overwriteRequestBody: [{ key: 'id', value: '1' }] }]
  })
  const result = portman.export({ format: 'postman' })
  expect(result.report.issues).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ severity: 'warning', capability: 'request-body-overwrite' })
    ])
  )
})
