import { enrichmentFixture, fixtureDocument } from '../../__tests__/testUtils/enrichmentFixtures'
import { overwriteRequestQueryParams } from '../core/overwrites/overwriteRequestQueryParams'
import { executePortmanCollection } from '../execution/nativeRunner'
import { CollectionPipeline } from '../pipeline'
import { PostmanPlugin } from '../generators/postman'
import { BrunoOpenApiConverter } from '../input/openapi'

it('overwrites repeated query values in order', () => {
  const { http } = enrichmentFixture()
  http.params = [
    { type: 'query', name: 'tag', value: 'old1' },
    { type: 'query', name: 'tag', value: 'old2' }
  ]
  overwriteRequestQueryParams(
    http,
    [
      { key: 'tag', value: 'one' },
      { key: 'tag', value: 'two' },
      { key: 'tag', value: 'three' }
    ],
    value => value
  )
  expect(http.params.map(p => p.value)).toEqual(['one', 'two', 'three'])
})

it('uses assigned values after static variable scopes', async () => {
  const { collection, op } = enrichmentFixture()
  const first: any = collection.collection.items![0]
  first.http.url = 'https://example.com/login'
  first.http.params = []
  first.http.body = undefined
  op.variableAssignments = [{ name: 'token', source: 'response.body', path: 'token' }]
  const second = JSON.parse(JSON.stringify(first))
  second.http.url = 'https://example.com/read'
  second.runtime = { variables: [{ name: 'token', value: 'request-placeholder' }] }
  collection.collection.items!.push(second)
  collection.operations.other = {
    ...op,
    requestId: 'other',
    itemPath: [1],
    variableAssignments: []
  }
  collection.collection.request = { variables: [{ name: 'token', value: 'root-placeholder' }] }
  const seen: string[] = []
  const report = await executePortmanCollection(collection, {
    variables: { token: 'cli-placeholder' },
    fetch: (async (url: any) => {
      seen.push(String(url))
      return new Response('{"token":"assigned"}', { status: 200 })
    }) as typeof fetch
  })
  expect(report.summary.failed).toBe(0)
  expect(seen).toHaveLength(2)
  // The second request resolves the token using the assigned value.
  second.http.url = 'https://example.com/read?token={{token}}'
  const resolved: string[] = []
  await executePortmanCollection(collection, {
    variables: { token: 'cli-placeholder' },
    fetch: (async (url: any) => {
      resolved.push(String(url))
      return new Response('{"token":"assigned"}', { status: 200 })
    }) as typeof fetch
  })
  expect(resolved[1]).toContain('token=assigned')
})

it('preserves folder defaults when bundling contract tests', async () => {
  const { collection } = enrichmentFixture()
  delete (collection.collection.info as any).type
  const items = collection.collection.items!
  collection.collection.items = [
    {
      info: { name: 'Tenant' },
      request: {
        headers: [{ name: 'X-Tenant', value: 'tenant' }],
        auth: { type: 'bearer', token: 'secret' }
      },
      items
    }
  ] as any
  const pipeline = new CollectionPipeline()
  pipeline.loadOpenCollection(
    collection.collection,
    {
      req_0_0: { method: 'POST', path: '/users/{id}', operationId: 'updateUser' }
    },
    fixtureDocument
  )
  pipeline.enrich({
    tests: { contractTests: [{ openApiOperationId: 'updateUser', statusCode: { enabled: true } }] }
  })
  pipeline.bundleContractTests()
  const bundled = pipeline.getPortmanCollection()!
  const folder: any = (bundled.collection.items![0] as any).items[0]
  expect(folder.request).toMatchObject({
    headers: [{ name: 'X-Tenant', value: 'tenant' }],
    auth: { type: 'bearer', token: 'secret' }
  })
})

it('keeps embedded Postman path values distinct across requests', () => {
  const document: any = {
    openapi: '3.0.3',
    info: { title: 'Paths', version: '1' },
    servers: [{ url: 'https://example.com' }],
    paths: Object.fromEntries(
      [
        ['/jobs/{id}:cancel', 'job-1'],
        ['/users/{id}:block', 'user-7']
      ].map(([path, value]) => [
        path,
        {
          get: {
            parameters: [
              { name: 'id', in: 'path', required: true, schema: { type: 'string', example: value } }
            ],
            responses: { '200': { description: 'OK' } }
          }
        }
      ])
    )
  }
  const collection = new BrunoOpenApiConverter().convert(document)
  const output: any = new PostmanPlugin().export(collection, { format: 'postman' }).data
  const values = output.variable.filter((v: any) => ['job-1', 'user-7'].includes(v.value))
  expect(values).toHaveLength(2)
  expect(new Set(values.map((v: any) => v.key)).size).toBe(2)
  for (const variable of values)
    expect(JSON.stringify(output.item)).toContain('{{' + variable.key + '}}')
})
