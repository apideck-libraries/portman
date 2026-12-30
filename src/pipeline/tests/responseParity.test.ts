import fs from '../../utils/filesystem'
import os from 'os'
import path from 'path'
import { Portman } from '../../Portman'
import { validateOpenCollection } from '../input/openapi'

const thing = {
  type: 'object',
  required: ['name'],
  properties: {
    id: { type: 'string', example: '9' },
    name: { type: 'string', example: 'Alice' },
    created: { type: 'string', readOnly: true, example: 'today' },
    password: { type: 'string', writeOnly: true, example: 'hidden' }
  }
}
const json = (schema: any) => ({ content: { 'application/json': { schema } } })
const spec: any = {
  openapi: '3.0.3',
  info: { title: 'Responses', version: '1' },
  servers: [{ url: 'https://example.com' }],
  components: {
    schemas: { Thing: thing },
    responses: {
      NotFound: {
        description: 'Not found',
        ...json({ type: 'object', properties: { message: { type: 'string', example: 'missing' } } })
      }
    }
  },
  paths: {
    '/things/{id}': {
      put: {
        operationId: 'update',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', example: '5' } },
          { name: 'q', in: 'query', schema: { type: 'string', example: 'z' } },
          { name: 'X-App', in: 'header', required: true, schema: { type: 'string', example: 'a' } }
        ],
        requestBody: json({ $ref: '#/components/schemas/Thing' }),
        responses: {
          '200': {
            description: 'Updated',
            ...json({ type: 'array', items: { $ref: '#/components/schemas/Thing' } })
          },
          '204': { description: 'Unchanged' },
          '404': { $ref: '#/components/responses/NotFound' },
          '5XX': { description: 'Server error' },
          default: { description: 'Other', ...json(thing) }
        }
      }
    },
    '/named': {
      get: {
        operationId: 'named',
        responses: {
          '200': {
            description: 'Named examples',
            content: {
              'application/json': {
                schema: thing,
                examples: {
                  first: { summary: 'First', value: { name: 'A', id: '1' } },
                  second: { value: { name: 'B' } }
                }
              },
              'text/plain': { example: 'plain' }
            }
          }
        }
      }
    }
  }
}

const parse = (text?: string) => {
  try {
    return JSON.parse(text!)
  } catch {
    return text || ''
  }
}

function savedResponses(collection: any) {
  const result: Record<string, unknown[]> = {}
  const visit = (item: any, parent: string): void => {
    const name = parent + '/' + item.name
    if (item.item) return item.item.forEach((child: any) => visit(child, name))
    result[name] = (item.response || []).map((response: any) => {
      const request = response.originalRequest
      const values = (entries: any[] = []) =>
        entries
          .map(e => [e.key.toLowerCase(), e.value, !!e.disabled])
          .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      return {
        name: response.name,
        code: response.code,
        status: response.status,
        headers: values(response.header),
        body: parse(response.body),
        request: {
          method: request.method,
          path: request.url.path,
          query: values(request.url.query),
          variables: values(request.url.variable),
          headers: values(request.header),
          body: parse(request.body?.raw)
        }
      }
    })
  }
  collection.item.forEach((item: any) => visit(item, ''))
  return result
}

async function compare(config: any, source: string | object = spec) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-responses-'))
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
  try {
    const local = typeof source === 'string' ? path.resolve(source) : path.join(dir, 'spec.json')
    if (typeof source !== 'string') await fs.writeJson(local, source)
    await fs.writeJson(path.join(dir, 'config.json'), config)
    const run = async (method: 'run' | 'runOpenCollection') => {
      const output = path.join(dir, method + '.json')
      const portman = new Portman({
        oaLocal: local,
        portmanConfigPath: path.join(dir, 'config.json'),
        portmanConfigFile: path.join(dir, 'config.json'),
        postmanConfigPath: path.resolve('postman-config.default.json'),
        output,
        runNewman: false,
        syncPostman: false,
        includeTests: true
      })
      await portman[method]()
      return savedResponses(await fs.readJson(output))
    }
    return { legacy: await run('run'), next: await run('runOpenCollection') }
  } finally {
    log.mockRestore()
    await fs.remove(dir)
  }
}

const count = (result: Record<string, unknown[]>) =>
  Object.values(result).reduce((total, responses) => total + responses.length, 0)

const variation = {
  name: 'missing',
  overwrites: [{ overwriteRequestPathVariables: [{ key: 'id', value: 'none', overwrite: true }] }],
  tests: { contractTests: [{ statusCode: { enabled: true } }] }
}

it.each([
  ['the default configuration', {}, 6],
  ['the setting disabled', { globals: { stripResponseExamples: false } }, 6],
  [
    'overwrites',
    {
      overwrites: [
        {
          openApiOperationId: 'update',
          overwriteRequestPathVariables: [{ key: 'id', value: '{{thingId}}', overwrite: true }],
          overwriteRequestBody: [{ key: 'name', value: 'Changed', overwrite: true }]
        }
      ]
    },
    6
  ],
  [
    'variations',
    {
      tests: {
        variationTests: [
          { openApiOperationId: 'update', openApiResponse: '404', variations: [variation] }
        ]
      }
    },
    11
  ],
  [
    'integration tests',
    {
      tests: {
        integrationTests: [
          {
            name: 'Flow',
            operations: [{ openApiOperationId: 'update', variations: [variation] }]
          }
        ]
      }
    },
    11
  ],
  [
    'replacements',
    {
      globals: {
        keyValueReplacements: { 'X-App': '{{app}}' },
        rawReplacements: [{ searchFor: 'missing', replaceWith: 'absent' }]
      }
    },
    6
  ],
  ['the setting enabled', { globals: { stripResponseExamples: true } }, 0]
] as [string, any, number][])(
  'saves the same responses as legacy with %s',
  async (_name, config, expected) => {
    const { legacy, next } = await compare({ version: 1, ...config })
    expect(count(legacy)).toBe(expected)
    expect(next).toEqual(legacy)
  },
  60000
)

it('saves the same responses as legacy for the CRM example', async () => {
  const { legacy, next } = await compare(
    { version: 1 },
    'examples/testsuite-contract-tests/crm.openapi.yml'
  )
  // Legacy adds a placeholder authorization header, repeats a documented content type, uses
  // other wording for some status texts and replaces examples below oneOf with generated text.
  const comparable = (result: Record<string, unknown[]>) =>
    Object.fromEntries(
      Object.entries(result).map(([name, responses]) => [
        name,
        responses.map((response: any) => ({
          name: response.name,
          code: response.code,
          headers: response.headers.filter(
            (h: any[], i: number, all: any[][]) => all.findIndex(x => x[0] === h[0]) === i
          ),
          fields: Object.keys(response.body).sort(),
          request: {
            ...response.request,
            headers: response.request.headers.filter((h: any[]) => h[0] !== 'authorization')
          }
        }))
      ])
    )
  expect(count(legacy)).toBeGreaterThan(0)
  expect(comparable(next)).toEqual(comparable(legacy))
}, 60000)

const operationSpec = (operation: any) => ({
  openapi: '3.0.3',
  info: { title: 'Case', version: '1' },
  servers: [{ url: 'https://example.com' }],
  paths: { '/case': { post: { operationId: 'case', ...operation } } }
})
const text = { type: 'object', properties: { a: { type: 'string', example: '1' } } }

it.each([
  [
    'every matching pair of named request and response examples',
    {
      requestBody: {
        content: {
          'application/json': {
            schema: text,
            examples: { one: { value: { a: 'r1' } }, two: { value: { a: 'r2' } } }
          }
        }
      },
      responses: {
        '200': {
          description: 'Pairs',
          content: {
            'application/json': {
              schema: text,
              examples: { one: { value: { a: '1' } }, two: { value: { a: '2' } } }
            }
          }
        },
        default: {
          description: 'Other',
          content: { 'application/json': { examples: { bad: { value: { a: 'x' } } } } }
        }
      }
    },
    3
  ],
  [
    'the status code as name without a description',
    { responses: { '201': { description: '' } } },
    1
  ]
] as [string, any, number][])(
  'saves %s like legacy',
  async (_name, operation, expected) => {
    const { legacy, next } = await compare({ version: 1 }, operationSpec(operation))
    expect(count(legacy)).toBe(expected)
    expect(next).toEqual(legacy)
  },
  60000
)

it('saves JSON like legacy when several media types are documented', async () => {
  const { legacy, next } = await compare(
    { version: 1 },
    operationSpec({
      responses: {
        '200': {
          description: 'Media',
          content: { 'application/xml': { schema: text }, 'application/json': { schema: text } }
        }
      }
    })
  )
  const [old] = Object.values(legacy)[0] as any[]
  const [saved] = Object.values(next)[0] as any[]
  expect(saved.body).toEqual({ a: '1' })
  // Legacy requests XML in the saved request although it saves the JSON response.
  expect(old.request.headers).toEqual([['accept', 'application/xml', false]])
  expect(saved).toEqual({
    ...old,
    request: { ...old.request, headers: [['accept', 'application/json', false]] }
  })
}, 60000)

it('saves the examples of an OpenCollection input', () => {
  const portman = new Portman()
  portman.loadOpenCollection({
    opencollection: '1.0.0',
    info: { name: 'Input' },
    items: [
      {
        info: { name: 'Get', type: 'http' },
        http: { method: 'GET', url: 'https://example.com/items' },
        examples: [
          { name: 'Found', response: { status: 200, body: { type: 'json', data: '{"a":1}' } } },
          { name: 'Missing', response: { status: 404 } }
        ]
      }
    ]
  } as any)
  portman.enrich({})
  const data = portman.export({ format: 'postman' }).data as any
  expect(data.item[0].response).toMatchObject([
    { name: 'Found', code: 200, status: 'OK', body: '{"a":1}' },
    { name: 'Missing', code: 404, status: 'Not Found' }
  ])
})

it('keeps every named example in OpenCollection output', () => {
  const portman = new Portman()
  portman.loadOpenApi(spec)
  portman.convert()
  portman.enrich({})
  const collection = portman.export({ format: 'opencollection' }).data as any
  validateOpenCollection(collection)
  const names: string[] = []
  const visit = (item: any): void => {
    if (item.items) return item.items.forEach(visit)
    if (item.http.url.includes('named')) names.push(...item.examples.map((e: any) => e.name))
  }
  collection.items.forEach(visit)
  expect(names).toEqual(['First', 'second', '200 Response'])
})
