import { BrunoOpenApiConverter } from '../../input/openapi'
import { fixtureDocument } from '../../../__tests__/testUtils/enrichmentFixtures'
import { OpenCollectionPlugin } from './plugin'
import { requestAt } from '../../core/model'

it('exports a validated OpenCollection without mutating its input', () => {
  const collection = new BrunoOpenApiConverter().convert(fixtureDocument)
  const original = JSON.stringify(collection)
  const result = new OpenCollectionPlugin().export(collection, {
    format: 'opencollection',
    layout: 'directory'
  })
  expect(result.data).toMatchObject({ bundled: false, info: { name: 'Fixture' } })
  expect(JSON.stringify(collection)).toBe(original)
})

it.each(['bundled', 'directory'] as const)(
  'puts inherited query credentials on URLs in the %s layout',
  layout => {
    const collection = new BrunoOpenApiConverter().convert({
      openapi: '3.0.3',
      info: { title: 'Query keys', version: '1' },
      servers: [{ url: 'https://example.com' }],
      paths: {
        '/private': { get: { responses: { '200': { description: 'OK' } } } },
        '/public': { get: { responses: { '200': { description: 'OK' } } } },
        '/other': { get: { responses: { '200': { description: 'OK' } } } }
      }
    } as any)
    collection.collection.request ||= {}
    collection.collection.request.auth = {
      type: 'apikey',
      key: 'api key',
      value: '{{token}} & more',
      placement: 'query'
    }
    const operations = Object.values(collection.operations)
    for (const op of operations) {
      const http = requestAt(collection.collection, op.itemPath).http!
      http.auth = 'inherit'
      if (op.source?.path === '/public') op.disableAuth = true
      if (op.source?.path === '/other') http.auth = { type: 'bearer', token: 'other' }
      if (op.source?.path === '/private') {
        http.url = '{{baseUrl}}/private?api%20key=old&api+key=older&keep=yes#section'
        http.params = [{ type: 'query', name: 'api key', value: 'old' }]
      }
    }
    const original = JSON.stringify(collection)
    const output = new OpenCollectionPlugin().export(collection, {
      format: 'opencollection',
      layout
    }).data as typeof collection.collection
    const request = (path: string) =>
      requestAt(output, operations.find(op => op.source?.path === path)!.itemPath).http!
    expect(request('/private').url).toBe(
      '{{baseUrl}}/private?keep=yes&api%20key={{token}}%20%26%20more#section'
    )
    expect(request('/private').auth).toBeUndefined()
    expect(request('/private').params).toEqual([])
    expect(request('/public').auth).toBeUndefined()
    expect(request('/public').url).not.toContain('api%20key')
    expect(request('/other').auth).toEqual({ type: 'bearer', token: 'other' })
    expect(JSON.stringify(collection)).toBe(original)
  }
)
