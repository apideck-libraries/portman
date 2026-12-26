import fs from '../../utils/filesystem'
import os from 'os'
import path from 'path'
import { Portman } from '../../Portman'

const ok = { responses: { '200': { description: 'OK' } } }
const get = (summary: string, extra = {}) => ({ get: { summary, ...extra, ...ok } })
const files = [{ url: 'https://files.example.com' }]
const info = { title: 'Case', version: '1' }
const servers = [{ url: 'https://api.example.com' }]
const serverSpec = {
  openapi: '3.0.3',
  info,
  servers: [...servers, { url: 'https://staging.example.com' }],
  paths: {
    '/users': get('Users'),
    '/files': { servers: files, ...get('Files'), post: { summary: 'Upload', ...ok } },
    '/archive': { servers: files, ...get('Archive') },
    '/same': { servers, ...get('Same') },
    '/region': {
      servers: [
        {
          url: 'https://{region}.example.com/{version}',
          variables: { region: { default: 'eu' }, version: { default: 'v2' } }
        }
      ],
      ...get('Region')
    },
    '/operation': get('Operation', { servers: [{ url: 'https://operation.example.com/v2/' }] })
  }
}
const category = {
  type: 'object',
  required: ['name'],
  properties: {
    name: { type: 'string', example: 'Books' },
    parent: { $ref: '#/components/schemas/Category' }
  }
}
const json = (schema: any) => ({ content: { 'application/json': { schema } } })
const circularSpec = {
  openapi: '3.0.3',
  info,
  servers,
  components: { schemas: { Category: category } },
  paths: {
    '/categories/{id}': {
      get: {
        summary: 'Circular',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'OK', ...json({ $ref: '#/components/schemas/Category' }) }
        }
      }
    },
    '/plain': {
      get: {
        summary: 'Plain',
        responses: {
          '200': {
            description: 'OK',
            ...json({ type: 'object', properties: { a: { type: 'string' } } })
          }
        }
      }
    }
  }
}

async function generate(spec: any, config: any = {}, options: any = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-servers-'))
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  try {
    await fs.writeJson(path.join(dir, 'spec.json'), spec)
    await fs.writeJson(path.join(dir, 'config.json'), { version: 1, ...config })
    const run = async (method: 'run' | 'runOpenCollection') => {
      const output = path.join(dir, method + '.json')
      const portman = new Portman({
        oaLocal: path.join(dir, 'spec.json'),
        portmanConfigPath: path.join(dir, 'config.json'),
        portmanConfigFile: path.join(dir, 'config.json'),
        postmanConfigPath: path.resolve('postman-config.default.json'),
        output,
        runNewman: false,
        syncPostman: false,
        includeTests: true,
        envFile: path.join(dir, 'environment'),
        ...options
      })
      await portman[method]()
      return fs.readJson(output)
    }
    const legacy = await run('run')
    const next = await run('runOpenCollection')
    return { legacy, next, warnings: warn.mock.calls.map(call => String(call[0])) }
  } finally {
    log.mockRestore()
    warn.mockRestore()
    await fs.remove(dir)
  }
}

const requests = (collection: any): Record<string, any> => {
  const result: Record<string, any> = {}
  const visit = (item: any): void => {
    if (item.item) item.item.forEach(visit)
    else result[item.name] = item
  }
  collection.item.forEach(visit)
  return result
}
const hosts = (collection: any) =>
  Object.fromEntries(
    Object.entries(requests(collection)).map(([name, item]) => [
      name,
      [item.request.url.host[0], item.response[0].originalRequest.url.host[0]]
    ])
  )
const variables = (collection: any): Record<string, string> =>
  Object.fromEntries(collection.variable.map((v: any) => [v.key, v.value]))
const script = (item: any): string =>
  (item.event || []).flatMap((e: any) => e.script.exec).join('\n')

it.each([
  ['the servers of the document', {}, {}],
  ['a base URL option', {}, { baseUrl: 'http://localhost:3050' }],
  [
    'a base URL overwrite',
    {
      overwrites: [
        {
          openApiOperation: 'GET::/files',
          overwriteRequestBaseUrl: { value: '{{other}}', overwrite: true }
        }
      ]
    },
    {}
  ]
])(
  'uses the same base URL variables as legacy with %s',
  async (_name, config, options) => {
    const { legacy, next } = await generate(serverSpec, config, options)
    expect(hosts(next)).toEqual(hosts(legacy))
    // Servers that no request uses are not exported.
    const { baseUrl1: unused, ...used } = variables(legacy)
    expect(unused).toBe('https://staging.example.com')
    expect(variables(next)).toEqual(used)
  },
  60000
)

it('keeps one base URL in the model and uses aliases only where an output needs them', async () => {
  const portman = new Portman()
  portman.loadOpenApi(serverSpec as any)
  portman.convert()
  portman.enrich({})
  expect(JSON.stringify(portman.getPortmanCollection())).not.toMatch(/baseUrl\d/)
  for (const format of ['opencollection', 'bruno']) {
    const text = JSON.stringify(portman.export({ format }).data)
    expect(text).toContain('{{baseUrl}}/files')
    expect(text).toContain('https://files.example.com')
    expect(text).not.toMatch(/baseUrl\d/)
  }
  const http = portman.export({ format: 'http' }).data
  expect(http).toContain('{{baseUrl2}}/files')
  expect(http).toContain('@baseUrl2 = https://files.example.com')
})

it('sends requests to their own server in native execution', async () => {
  const portman = new Portman()
  portman.loadOpenApi(serverSpec as any)
  portman.convert({}, 'http://localhost:3050')
  portman.enrich({})
  const urls: string[] = []
  await portman.execute({
    fetch: (async (url: any) => {
      urls.push(String(url))
      return new Response('{}')
    }) as typeof fetch
  })
  // A path that repeats the main server follows the base URL option.
  expect(urls.sort()).toEqual([
    'http://localhost:3050/same',
    'http://localhost:3050/users',
    'https://eu.example.com/v2/region',
    'https://files.example.com/archive',
    'https://files.example.com/files',
    'https://files.example.com/files',
    'https://operation.example.com/v2/operation'
  ])
})

it('uses the configured global baseUrl for writes and preserves explicit servers', async () => {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Writes', version: '1' },
    servers: [{ url: 'https://production.example.com/v1' }],
    paths: {
      '/items': { post: { operationId: 'create', ...ok } },
      '/items/{id}': {
        delete: {
          operationId: 'delete',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string', example: '42' } }
          ],
          ...ok
        }
      },
      '/files': {
        servers: [{ url: 'https://files.example.com' }],
        post: { operationId: 'upload', ...ok }
      },
      '/special': {
        post: {
          operationId: 'special',
          servers: [{ url: 'https://special.example.com' }],
          ...ok
        }
      }
    }
  })
  portman.convert()
  portman.enrich({
    globals: { collectionVariables: { baseUrl: 'https://staging.example.com/v2' } }
  })
  const requests: string[] = []
  const report = await portman.execute({
    fetch: (async (url: any, init: RequestInit) => {
      requests.push(init.method + ' ' + String(url))
      return new Response('{}')
    }) as typeof fetch
  })
  expect(report.summary.failed).toBe(0)
  expect(requests.sort()).toEqual(
    [
      'POST https://staging.example.com/v2/items',
      'DELETE https://staging.example.com/v2/items/42',
      'POST https://files.example.com/files',
      'POST https://special.example.com/special'
    ].sort()
  )
})

it('still reports request variables that Postman cannot represent', () => {
  const portman = new Portman()
  portman.loadOpenCollection({
    opencollection: '1.0.0',
    info: { name: 'Input' },
    items: [
      {
        info: { name: 'Get', type: 'http' },
        http: { method: 'GET', url: '{{baseUrl}}/items/{{id}}' },
        runtime: {
          variables: [
            { name: 'baseUrl', value: 'https://items.example.com' },
            { name: 'id', value: '1' }
          ]
        }
      }
    ]
  } as any)
  portman.enrich({})
  expect(() => portman.export({ format: 'postman' })).toThrow(
    'Unsupported OpenCollection actions or variables'
  )
})

it('separates server variables that have different defaults', () => {
  const server = (region: string) => [
    { url: 'https://{region}.example.com/' + region, variables: { region: { default: region } } }
  ]
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info,
    servers,
    paths: {
      '/eu': { servers: server('eu'), ...get('EU') },
      '/us': { servers: server('us'), ...get('US') }
    }
  } as any)
  portman.convert()
  portman.enrich({})
  expect(variables(portman.export({ format: 'postman' }).data)).toMatchObject({
    region: 'eu',
    baseUrl1: 'https://{{region}}.example.com/eu',
    baseUrl2: 'https://us.example.com/us'
  })
})

it('skips schema validation for circular schemas like legacy', async () => {
  const { legacy, next, warnings } = await generate(
    circularSpec,
    {
      tests: {
        contractTests: [
          {
            openApiOperation: '*::/*',
            statusSuccess: { enabled: true },
            schemaValidation: { enabled: true }
          }
        ]
      }
    },
    { ignoreCircularRefs: true }
  )
  for (const collection of [legacy, next]) {
    const { Circular, Plain } = requests(collection)
    expect(script(Circular)).toContain('Disabled due to Circular Reference')
    // Legacy omits the opening bracket.
    expect(script(Circular)).toMatch(
      /console\.log\(['"]\[?GET\]::\/categories\/:id response is not being validated against your spec!['"]\)/
    )
    expect(script(Circular)).toContain('Status code is 2xx')
    expect(script(Circular)).not.toContain('Schema is valid')
    expect(script(Plain)).toContain('Schema is valid')
    expect(script(Plain)).not.toContain('Circular')
  }
  expect(warnings.filter(w => w.includes('Schema validation skipped'))).toHaveLength(1)
}, 60000)
