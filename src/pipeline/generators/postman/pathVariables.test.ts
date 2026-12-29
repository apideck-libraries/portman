import { CollectionPipeline } from '../../pipeline'

function exportPaths(config: Parameters<CollectionPipeline['enrich']>[0] = {}): any {
  const document = {
    openapi: '3.0.3',
    info: { title: 'Paths', version: '1' },
    servers: [{ url: 'https://example.com' }],
    paths: Object.fromEntries(
      [
        ['/jobs/{id}:cancel', 'job-1', 'cancelJob'],
        ['/users/{id}:block', 'user-7', 'blockUser']
      ].map(([path, value, operationId]) => [
        path,
        {
          get: {
            operationId,
            parameters: [
              { name: 'id', in: 'path', required: true, schema: { type: 'string', example: value } }
            ],
            responses: { '200': { description: 'OK' } }
          }
        }
      ])
    )
  }
  const pipeline = new CollectionPipeline()
  pipeline.loadOpenApi(document)
  pipeline.convert()
  pipeline.enrich(config)
  return pipeline.export({ format: 'postman' }).data
}

function requests(items: any[]): any[] {
  return items.flatMap(item => (item.item ? requests(item.item) : [item.request]))
}

it('uses a configured collection variable for embedded path parameters', () => {
  const output = exportPaths({ globals: { collectionVariables: { id: 'from-config' } } })
  expect(output.variable).toContainEqual({ key: 'id', value: 'from-config', type: 'string' })
  expect(requests(output.item).map(request => request.url.path.join('/'))).toEqual([
    'jobs/{{id}}:cancel',
    'users/{{id}}:block'
  ])
})

it('keeps generated values separate when there is no configured variable', () => {
  const output = exportPaths()
  const variables = output.variable.filter((v: any) => ['job-1', 'user-7'].includes(v.value))
  expect(variables).toHaveLength(2)
  expect(new Set(variables.map((v: any) => v.key)).size).toBe(2)
  for (const variable of variables)
    expect(JSON.stringify(output.item)).toContain('{{' + variable.key + '}}')
})

it('preserves explicit request path overwrites when a collection variable exists', () => {
  const output = exportPaths({
    globals: { collectionVariables: { id: 'from-config' } },
    overwrites: [
      {
        openApiOperationId: 'cancelJob',
        overwriteRequestPathVariables: [{ key: 'id', value: 'explicit-job' }]
      }
    ]
  })
  const urls = requests(output.item).map(request => request.url.path.join('/'))
  expect(urls).toContain('users/{{id}}:block')
  const override = output.variable.find((v: any) => v.value === 'explicit-job')
  expect(override).toBeDefined()
  expect(urls).toContain('jobs/{{' + override.key + '}}:cancel')
  expect(override.key).not.toBe('id')
})

it('keeps an explicit literal independent of a configured variable with the same value', () => {
  const output = exportPaths({
    globals: { collectionVariables: { id: 'same' } },
    overwrites: [
      {
        openApiOperationId: 'cancelJob',
        overwriteRequestPathVariables: [{ key: 'id', value: 'same' }]
      }
    ]
  })
  const urls = requests(output.item).map(request => request.url.path.join('/'))
  expect(urls).toContain('users/{{id}}:block')
  expect(urls).not.toContain('jobs/{{id}}:cancel')
  const alias = output.variable.find((v: any) => v.key !== 'id' && v.value === 'same')
  expect(urls).toContain('jobs/{{' + alias.key + '}}:cancel')
})
