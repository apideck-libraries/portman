jest.setTimeout(30000)

import { Portman } from '../../Portman'
import { requestAt } from '../core/model'
import type { OpenApiDocument } from '../core/model'
import { evaluateAssertion } from '../execution/nativeAssertions'
import { renderAssertion } from '../generators/shared/render'
import { fuzzCases } from '../core/fuzz'

const spec: OpenApiDocument = {
  openapi: '3.0.3',
  info: { title: 'Regression', version: '1' },
  servers: [{ url: 'https://api.example.com' }],
  security: [{ bearerAuth: [] }],
  components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } } },
  paths: {
    '/users/{id}': {
      post: {
        operationId: 'updateUser',
        summary: 'Update user',
        description: 'Update a user',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', example: '42' } },
          {
            name: 'limit',
            in: 'query',
            required: true,
            schema: { type: 'string', example: 'old' }
          },
          {
            name: 'X-Test',
            in: 'header',
            required: true,
            schema: { type: 'string', example: 'old' }
          }
        ],
        requestBody: {
          content: {
            'application/json': {
              example: { id: 42, created_at: 'yesterday', name: 'Alice' },
              schema: {
                type: 'object',
                properties: {
                  id: { type: 'integer', readOnly: true },
                  created_at: { type: 'string', readOnly: true },
                  name: { type: 'string' }
                }
              }
            }
          }
        },
        responses: { '200': { description: 'Updated' } }
      }
    },
    '/public': {
      get: { operationId: 'public', security: [], responses: { '200': { description: 'OK' } } }
    }
  }
}

function pipeline(document: OpenApiDocument = spec): Portman {
  const portman = new Portman()
  portman.loadOpenApi(document)
  portman.convert()
  portman.enrich({})
  return portman
}

function operation(portman: Portman, id: string) {
  return Object.values(portman.getPortmanCollection()!.operations).find(
    op => op.source?.operationId === id
  )!
}

it('preserves explicit descriptions without promoting summaries to descriptions', () => {
  const input: OpenApiDocument = {
    openapi: '3.0.3',
    info: { title: 'Descriptions', version: '1' },
    paths: {
      '/described': {
        get: {
          summary: 'Short title',
          description: 'Full description',
          responses: { '200': { description: 'OK' } }
        }
      },
      '/summary': {
        get: { summary: 'Short title', responses: { '200': { description: 'OK' } } }
      }
    }
  }
  const portman = new Portman()
  portman.loadOpenApi(input)
  const collection = portman.convert()
  const requests = Object.values(collection.operations).map(op =>
    requestAt(collection.collection, op.itemPath)
  )
  expect(requests[0].docs).toBe('Full description')
  expect(requests[1].docs || requests[1].info?.description).toBeFalsy()
})

it('applies default overwrites, inserts, appends and operation templates', () => {
  const portman = pipeline()
  const enriched = portman.enrich({
    overwrites: [
      {
        openApiOperationId: 'updateUser',
        overwriteRequestHeaders: [
          { key: 'X-Test', value: '-new', overwrite: false },
          { key: 'X-New', value: '<operationId>' }
        ],
        overwriteRequestQueryParams: [
          { key: 'limit', value: 'new' },
          { key: 'extra', value: '<method>' }
        ],
        overwriteRequestPathVariables: [{ key: 'id', value: '<operationId>' }],
        overwriteRequestBody: [
          { key: 'name', value: 'Bob' },
          { key: 'extra', value: '<operationId>' }
        ]
      }
    ]
  })
  const op = Object.values(enriched.operations).find(o => o.source?.operationId === 'updateUser')!
  const http = requestAt(enriched.collection, op.itemPath).http!
  expect(http.headers).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: 'X-Test', value: 'old-new' }),
      expect.objectContaining({ name: 'X-New', value: 'updateUser' })
    ])
  )
  expect(http.params).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: 'limit', value: 'new' }),
      expect.objectContaining({ name: 'extra', value: 'post' }),
      expect.objectContaining({ name: 'id', value: 'updateUser' })
    ])
  )
  expect(JSON.parse((http.body as any).data)).toMatchObject({ name: 'Bob', extra: 'updateUser' })
})

it('honors optional parameter settings for query, headers and exploded objects', () => {
  const input: OpenApiDocument = {
    openapi: '3.0.3',
    info: { title: 'Optional', version: '1' },
    paths: {
      '/search': {
        get: {
          operationId: 'search',
          parameters: [
            {
              name: 'required',
              in: 'query',
              required: true,
              schema: { type: 'string', default: 'yes' }
            },
            { name: 'optional', in: 'query', schema: { type: 'string', default: 'maybe' } },
            {
              name: 'filter',
              in: 'query',
              style: 'deepObject',
              explode: true,
              schema: { type: 'object', properties: { name: { type: 'string', example: 'Alice' } } }
            },
            { name: 'X-Optional', in: 'header', schema: { type: 'string', default: 'value' } }
          ],
          responses: { '200': { description: 'OK' } }
        }
      }
    }
  }
  const portman = new Portman()
  portman.loadOpenApi(input)
  const base = portman.convert({ enableOptionalParameters: false })
  const op = Object.values(base.operations)[0]
  const http = requestAt(base.collection, op.itemPath).http!
  expect(http.params?.find(p => p.name === 'required')?.disabled).toBeFalsy()
  expect(http.params?.find(p => p.name === 'optional')?.disabled).toBe(true)
  expect(http.params?.find(p => p.name === 'filter[name]')?.disabled).toBe(true)
  expect(http.params?.find(p => p.name === 'name')).toBeUndefined()
  expect(http.headers?.find(p => p.name === 'X-Optional')?.disabled).toBe(true)
  const enriched = portman.enrich({
    overwrites: [
      {
        openApiOperationId: 'search',
        overwriteRequestQueryParams: [{ key: 'optional', value: 'enabled' }]
      }
    ]
  })
  expect(
    requestAt(enriched.collection, op.itemPath).http?.params?.find(p => p.name === 'optional')
  ).toMatchObject({ value: 'enabled' })
  expect(
    requestAt(enriched.collection, op.itemPath).http?.params?.find(p => p.name === 'optional')
      ?.disabled
  ).toBeFalsy()
  const enabled = portman.convert({ enableOptionalParameters: true })
  expect(
    requestAt(enabled.collection, Object.values(enabled.operations)[0].itemPath).http?.params?.find(
      p => p.name === 'optional'
    )?.disabled
  ).toBeFalsy()
})

it('expands schema-generated arrays before applying indexed body overwrites', () => {
  const schema = {
    type: 'object',
    properties: {
      links: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            url: { type: 'string', example: 'https://example.com' }
          }
        }
      },
      single: { type: 'array', maxItems: 1, items: { type: 'string', example: 'one' } }
    }
  }
  const input: OpenApiDocument = {
    openapi: '3.0.3',
    info: { title: 'Arrays', version: '1' },
    paths: {
      '/users': {
        post: {
          operationId: 'create',
          requestBody: { content: { 'application/json': { schema } } },
          responses: { '200': { description: 'OK' } }
        }
      }
    }
  }
  const portman = new Portman()
  portman.loadOpenApi(input)
  const base = portman.convert()
  const op = Object.values(base.operations)[0]
  const body = JSON.parse((requestAt(base.collection, op.itemPath).http!.body as any).data)
  expect(body.links).toHaveLength(2)
  expect(body.single).toHaveLength(1)
  const result = portman.enrich({
    overwrites: [
      {
        openApiOperationId: 'create',
        overwriteRequestBody: [
          { key: 'links[0]', remove: true },
          { key: 'links[0].url', value: 'changed' }
        ]
      }
    ]
  })
  expect(
    JSON.parse((requestAt(result.collection, op.itemPath).http!.body as any).data).links
  ).toEqual([{ url: 'changed' }])
})

it('removes and inserts path segments with path variable overwrites', () => {
  const portman = pipeline()
  const result = portman.enrich({
    overwrites: [
      {
        openApiOperationId: 'updateUser',
        overwriteRequestPathVariables: [
          { key: 'id', remove: true },
          { key: 'version', value: 'v1' }
        ]
      }
    ]
  })
  const op = Object.values(result.operations).find(o => o.source?.operationId === 'updateUser')!
  const http = requestAt(result.collection, op.itemPath).http!
  expect(http.url).toBe('{{baseUrl}}/users/:version')
  expect(http.params?.find(p => p.type === 'path' && p.name === 'id')).toBeUndefined()
  expect(http.params?.find(p => p.type === 'path' && p.name === 'version')?.value).toBe('v1')
})

it('uses original values and legacy labels for fuzz length variations', () => {
  const cases = fuzzCases(
    {
      name: 'invalid',
      tests: {},
      fuzzing: [
        {
          requestHeaders: [
            { minLengthFields: { enabled: true }, maxLengthFields: { enabled: true } }
          ]
        }
      ]
    },
    {
      parameters: [{ name: 'X-Name', in: 'header', schema: { minLength: 3, maxLength: 6 } }]
    },
    {},
    { headers: [{ name: 'X-Name', value: 'Alice' }] }
  )
  expect(cases).toEqual([
    {
      name: 'minimum length X-Name',
      overwrite: {
        overwriteRequestHeaders: [{ key: 'X-Name', value: 'Al', overwrite: true, disable: false }]
      }
    },
    {
      name: 'maximum length X-Name',
      overwrite: {
        overwriteRequestHeaders: [
          { key: 'X-Name', value: 'AliceAA', overwrite: true, disable: false }
        ]
      }
    }
  ])
})

it('generates fuzz cases for referenced nested request schemas', () => {
  const cases = fuzzCases(
    {
      name: 'invalid',
      tests: {},
      fuzzing: [
        {
          requestBody: [
            { requiredFields: { enabled: true }, minimumNumberFields: { enabled: true } }
          ]
        }
      ]
    },
    {
      requestBody: {
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: { links: { type: 'array', items: { $ref: '#/components/schemas/Link' } } }
            }
          }
        }
      }
    },
    {},
    undefined,
    {
      components: {
        schemas: {
          Link: {
            type: 'object',
            required: ['url'],
            properties: { url: { type: 'string' }, code: { type: 'integer', minimum: 1 } }
          }
        }
      }
    }
  )
  expect(cases.map(entry => entry.name)).toEqual([
    'required links[0].url',
    'minimum number value links[0].code'
  ])
})

it('preserves raw JSON variable substitutions through overwrites and Postman export', () => {
  const portman = pipeline()
  portman.enrich({
    overwrites: [
      {
        openApiOperationId: 'updateUser',
        overwriteRequestBody: [
          { key: 'amount', value: '{{$randomInt}}' },
          { key: 'enabled', value: '{{{enabled}}}' },
          { key: 'name', value: '{{name}}' }
        ]
      }
    ]
  })
  const data = portman.export({ format: 'postman' }).data as any
  const flatten = (items: any[]): any[] =>
    items.flatMap(item => (item.item ? flatten(item.item) : [item]))
  const raw = flatten(data.item).find(item => item.name === 'Update user').request.body.raw
  expect(raw).toContain('"amount": {{$randomInt}}')
  expect(raw).toContain('"enabled": {{enabled}}')
  expect(raw).toContain('"name": "{{name}}"')
  const open = portman.export({ format: 'opencollection' }).data as any
  const flattenOpen = (items: any[]): any[] =>
    items.flatMap(item => (item.items ? flattenOpen(item.items) : [item]))
  expect(
    flattenOpen(open.items).find(item => item.info.name === 'Update user').http.body.data
  ).toContain('"enabled": {{enabled}}')
  expect(portman.export({ format: 'http' }).data).toContain('"enabled": {{enabled}}')
  const bruno = portman.export({ format: 'bruno' }).data as { files: Record<string, string> }
  expect(Object.values(bruno.files).some(file => file.includes('"enabled": {{enabled}}'))).toBe(
    true
  )
})

it('resolves raw JSON variables as typed values in the native runner', async () => {
  const portman = pipeline()
  portman.enrich({
    overwrites: [
      {
        openApiOperationId: 'updateUser',
        overwriteRequestBody: [{ key: 'enabled', value: '{{{enabled}}}' }]
      }
    ]
  })
  let sent: unknown
  await portman.execute({
    variables: { baseUrl: 'https://api.example.com', bearerToken: 'secret', enabled: 'true' },
    fetch: (async (_url, init) => {
      if (init?.method === 'POST') sent = JSON.parse(String(init.body))
      return new Response('{}', { status: 200 })
    }) as typeof fetch
  })
  expect(sent).toMatchObject({ enabled: true })
})

it('preserves legacy bearer variables and never inherits auth for public operations', () => {
  const portman = pipeline()
  const data = portman.export({ format: 'postman' }).data as any
  expect(JSON.stringify(data)).toContain('{{bearerToken}}')
  const publicOp = operation(portman, 'public')
  expect(publicOp.disableAuth).toBe(true)
  const find = (items: any[]): any[] =>
    items.flatMap(item => (item.item ? find(item.item) : [item]))
  const publicRequest = find(data.item).find(
    item => item.name === '/public' || item.name === 'public'
  ).request
  expect(publicRequest.auth.type).toBe('noauth')
  expect(() => portman.export({ format: 'opencollection' })).not.toThrow()
})

it('chooses anonymous access when an OpenAPI security alternative is empty', () => {
  const document = JSON.parse(JSON.stringify(spec)) as any
  document.paths['/public'].get.security = [{}, { bearerAuth: [] }]
  const portman = pipeline(document)
  expect(operation(portman, 'public').disableAuth).toBe(true)
  const data = portman.export({ format: 'postman' }).data as any
  const find = (items: any[]): any[] =>
    items.flatMap(item => (item.item ? find(item.item) : [item]))
  expect(
    find(data.item).find(item => item.name === '/public' || item.name === 'public').request.auth
      .type
  ).toBe('noauth')
})

it('does not apply global credential overrides to explicitly public operations', () => {
  const portman = pipeline()
  const result = portman.enrich({
    globals: { securityOverwrites: { bearer: { token: '{{custom}}' } } }
  })
  expect(result.collection.request?.auth).toBeUndefined()
  expect(operation(portman, 'public').disableAuth).toBe(true)
  expect(
    requestAt(result.collection, operation(portman, 'updateUser').itemPath).http?.auth
  ).toMatchObject({ type: 'bearer', token: '{{custom}}' })
  expect(() => portman.export({ format: 'opencollection' })).not.toThrow()
})

it('keeps variation identities valid after folder ordering', () => {
  const portman = pipeline()
  const result = portman.enrich({
    globals: { orderOfFolders: ['Variation Tests'] },
    tests: {
      variationTests: [
        { openApiOperationId: 'updateUser', variations: [{ name: 'Unauthorized', tests: {} }] }
      ]
    }
  })
  const variation = Object.values(result.operations).find(op =>
    op.requestId.startsWith('variation_')
  )!
  expect(requestAt(result.collection, variation.itemPath).info?.name).toBe(
    'Update user[Unauthorized]'
  )
  expect(() => portman.export({ format: 'postman' })).not.toThrow()
})

it('uses operation tags consistently for chained variables and overwrites', async () => {
  const document: OpenApiDocument = {
    openapi: '3.0.3',
    info: { title: 'Chaining', version: '1' },
    servers: [{ url: 'https://api.example.com' }],
    paths: {
      '/leads': {
        post: {
          operationId: 'leadsOne',
          tags: ['Leads'],
          responses: { '200': { description: 'OK' } }
        }
      },
      '/leads/{id}': {
        get: {
          operationId: 'getLead',
          tags: ['Leads'],
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'OK' } }
        }
      }
    }
  }
  const portman = pipeline(document)
  const result = portman.enrich({
    globals: { variableCasing: 'snakeCase' },
    assignVariables: [
      {
        openApiOperationId: 'leadsOne',
        collectionVariables: [
          { responseBodyProp: 'data.id', name: '<tag>Id' },
          { responseHeaderProp: 'Operation-Location' },
          { responseBodyProp: 'data.<tag>', name: '<tag1>Value' }
        ]
      }
    ],
    overwrites: [
      {
        openApiOperationId: 'getLead',
        overwriteRequestPathVariables: [{ key: 'id', value: '{{<tag>Id}}' }]
      }
    ]
  })
  const create = Object.values(result.operations).find(op => op.source?.operationId === 'leadsOne')!
  const read = Object.values(result.operations).find(op => op.source?.operationId === 'getLead')!
  expect(create.variableAssignments.map(v => v.name)).toEqual([
    'leads_id',
    'leads_one_operation_location',
    'leads_value'
  ])
  expect(create.variableAssignments[2].path).toBe('data.leads')
  expect(
    requestAt(result.collection, read.itemPath).http?.params?.find(p => p.name === 'id')?.value
  ).toBe('{{leads_id}}')
  const urls: string[] = []
  const report = await portman.execute({
    variables: { baseUrl: 'https://api.example.com' },
    fetch: (async url => {
      urls.push(String(url))
      return new Response(JSON.stringify({ data: { id: '123', leads: 'value' } }), {
        status: 200,
        headers: { 'Operation-Location': '/leads/123' }
      })
    }) as typeof fetch
  })
  expect(report.summary.passed).toBe(2)
  expect(urls).toEqual(['https://api.example.com/leads', 'https://api.example.com/leads/123'])
})

it('groups variations under one root and reuses the source folder group', () => {
  const document: OpenApiDocument = {
    openapi: '3.0.3',
    info: { title: 'Folders', version: '1' },
    paths: {
      '/one': {
        get: { operationId: 'one', tags: ['Leads'], responses: { '200': { description: 'OK' } } }
      },
      '/two': {
        get: { operationId: 'two', tags: ['Leads'], responses: { '200': { description: 'OK' } } }
      },
      '/three': {
        get: {
          operationId: 'three',
          tags: ['Contacts'],
          responses: { '200': { description: 'OK' } }
        }
      }
    }
  }
  const portman = new Portman()
  portman.loadOpenApi(document)
  portman.convert({ folderStrategy: 'Tags' })
  const result = portman.enrich({
    globals: { orderOfFolders: ['Variation Tests'] },
    tests: {
      variationTests: ['one', 'two', 'one', 'three'].map(openApiOperationId => ({
        openApiOperationId,
        variations: [{ name: 'Invalid', tests: {} }]
      }))
    }
  })
  const roots = result.collection.items!.filter(
    item => 'items' in item && item.info?.name === 'Variation Tests'
  )
  expect(roots).toHaveLength(1)
  const root = roots[0]
  if (!('items' in root)) throw new Error('Expected variation folder')
  expect(
    root.items?.map(item => ('items' in item ? [item.info?.name, item.items?.length] : []))
  ).toEqual([
    ['Leads Variations', 3],
    ['Contacts Variations', 1]
  ])
  for (const op of Object.values(result.operations))
    expect(requestAt(result.collection, op.itemPath).http).toBeDefined()
  expect(() => portman.export({ format: 'postman' })).not.toThrow()
})

it('resolves wildcard response paths in native and generated assertions', () => {
  const assertion = {
    type: 'body' as const,
    name: 'urls',
    path: 'data.websites[*].url',
    check: { contains: 'https://' }
  }
  const response = {
    status: 200,
    elapsedMs: 1,
    headers: {},
    text: '',
    body: { data: { websites: [{ url: 'https://example.com' }, { url: 'https://example.org' }] } }
  }
  expect(evaluateAssertion(assertion, response).passed).toBe(true)
  expect(
    evaluateAssertion({ ...assertion, check: { equals: 'https://example.org' } }, response).passed
  ).toBe(true)
  expect(evaluateAssertion({ ...assertion, check: { equals: 'missing' } }, response).passed).toBe(
    false
  )
  expect(
    evaluateAssertion(
      { ...assertion, check: { exists: false } },
      {
        ...response,
        body: { data: { websites: [] } }
      }
    ).passed
  ).toBe(true)
  const script = renderAssertion(assertion, 'postman')
  expect(script).toContain('flatMap')
})

it('matches wildcard values before evaluating conditional content checks', () => {
  const response = {
    status: 200,
    elapsedMs: 1,
    headers: {},
    text: '',
    body: { data: { websites: [{ url: 'https://other.example' }] } }
  }
  const assertion = {
    type: 'body' as const,
    name: 'exists',
    path: 'data.websites[*].url',
    match: 'https://expected.example',
    check: { exists: true }
  }
  expect(evaluateAssertion(assertion, response).passed).toBe(false)
  expect(
    evaluateAssertion(
      {
        ...assertion,
        name: 'value',
        whenPresent: true,
        check: { equals: 'https://expected.example' }
      },
      response
    )
  ).toEqual({ name: 'value', passed: true, skipped: true })
})

it('omits readOnly fields from request examples and preserves descriptions', () => {
  const portman = pipeline()
  const op = operation(portman, 'updateUser')
  const http = requestAt(portman.getPortmanCollection()!.collection, op.itemPath).http!
  expect(JSON.parse((http.body as any).data)).toEqual({ name: 'Alice' })
  expect((portman.getOpenCollection() as any).items).toBeDefined()
  const postman = portman.export({ format: 'postman' }).data as any
  const flatten = (items: any[]): any[] =>
    items.flatMap(item => (item.item ? flatten(item.item) : [item]))
  expect(JSON.stringify(flatten(postman.item).find(item => item.name === 'Update user'))).toContain(
    'Update a user'
  )
})

it('skips unmatched operations in wildcard contract tests', () => {
  const input = JSON.parse(JSON.stringify(spec))
  input.paths['/public'].get.responses = { '404': { description: 'Not found' } }
  const portman = pipeline(input)
  expect(() =>
    portman.enrich({
      tests: { contractTests: [{ openApiOperation: '*::/*', statusSuccess: { enabled: true } }] }
    })
  ).not.toThrow()
  expect(operation(portman, 'public').assertions).toHaveLength(0)
})

it('keeps request IDs stable when paths are reordered', () => {
  const first = pipeline()
  const reordered = JSON.parse(JSON.stringify(spec))
  reordered.paths = Object.fromEntries(Object.entries(reordered.paths).reverse())
  const second = pipeline(reordered)
  expect(operation(first, 'updateUser').requestId).toBe(operation(second, 'updateUser').requestId)
  expect(operation(first, 'public').requestId).toBe(operation(second, 'public').requestId)
})
