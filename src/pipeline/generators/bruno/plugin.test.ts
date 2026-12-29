import { BrunoOpenApiConverter } from '../../input/openapi'
import { fixtureDocument } from '../../../__tests__/testUtils/enrichmentFixtures'
import { BrunoPlugin } from './plugin'
import { bruToJsonV2 } from '@usebruno/lang'
import { clone, requestAt } from '../../core/model'

it('generates Bruno collection files', () => {
  const collection = new BrunoOpenApiConverter().convert(fixtureDocument)
  const result = new BrunoPlugin().export(collection, { format: 'bruno' })
  const files = (result.data as { files: Record<string, string> }).files
  expect(files['bruno.json']).toBeDefined()
  expect(Object.keys(files).some(file => file.endsWith('.bru'))).toBe(true)
})

it('materializes inherited and request query API keys in both Bruno formats', () => {
  const collection = new BrunoOpenApiConverter().convert({
    openapi: '3.0.3',
    info: { title: 'Keys', version: '1' },
    servers: [{ url: 'https://example.com' }],
    components: { securitySchemes: { key: { type: 'apiKey', in: 'query', name: 'api_key' } } },
    security: [{ key: [] }],
    paths: {
      '/root': { get: { responses: { '200': { description: 'OK' } } } },
      '/local': { get: { responses: { '200': { description: 'OK' } } } },
      '/public': { get: { security: [], responses: { '200': { description: 'OK' } } } }
    }
  } as any)
  collection.collection.request!.auth = {
    type: 'apikey',
    key: 'api_key',
    value: '{{apiKey}}',
    placement: 'query'
  }
  const operations = Object.values(collection.operations)
  const rootOperation = operations.find(op => op.source?.path === '/root')!
  requestAt(collection.collection, rootOperation.itemPath).http!.auth = 'inherit'
  const local = operations.find(op => op.source?.path === '/local')!
  const http = requestAt(collection.collection, local.itemPath).http!
  http.auth = { type: 'apikey', key: 'local_key', value: '{{localKey}}', placement: 'query' }
  http.params = [
    { type: 'query', name: 'tag', value: 'a' },
    { type: 'query', name: 'tag', value: 'b' },
    { type: 'query', name: 'local_key', value: 'old' },
    { type: 'query', name: 'local_key', value: 'old2' }
  ]
  const plugin = new BrunoPlugin()
  const files = (plugin.export(clone(collection), { format: 'bruno' }).data as any).files
  const bundle = plugin.export(clone(collection), { format: 'bruno-json' }).data as any
  const requests: any[] = []
  const visit = (items: any[]) => {
    for (const item of items) {
      if (item.type === 'http-request') requests.push(item.request)
      else if (item.items) visit(item.items)
    }
  }
  visit(bundle.items)
  const root = requests.find(r => r.url.includes('/root'))
  const explicit = requests.find(r => r.url.includes('/local'))
  const publicRequest = requests.find(r => r.url.includes('/public'))
  expect(root.url).toContain('api_key={{apiKey}}')
  expect(root.auth.mode).toBe('none')
  expect(explicit.url).toContain('tag=a&tag=b')
  expect(explicit.url.match(/local_key=/g)).toHaveLength(1)
  expect(explicit.url).toContain('local_key={{localKey}}')
  expect(explicit.auth.mode).toBe('none')
  expect(publicRequest.url).not.toContain('api_key')
  for (const request of requests) {
    const file = Object.values(files).find((content: any) =>
      content.includes('url: ' + request.url + '\n')
    )
    expect(file).toBeDefined()
  }
})

it('materializes query API keys inherited from a folder', () => {
  const collection = new BrunoOpenApiConverter().convert({
    openapi: '3.0.3',
    info: { title: 'Folder keys', version: '1' },
    servers: [{ url: 'https://example.com' }],
    paths: { '/test': { get: { responses: { '200': { description: 'OK' } } } } }
  } as any)
  const op = Object.values(collection.operations)[0]
  requestAt(collection.collection, op.itemPath).http!.auth = 'inherit'
  const folder = collection.collection.items![op.itemPath[0]] as any
  folder.request ||= {}
  folder.request.auth = {
    type: 'apikey',
    key: 'folder_key',
    value: 'folder-value',
    placement: 'query'
  }
  const bundle = new BrunoPlugin().export(collection, { format: 'bruno-json' }).data as any
  const request = bundle.items[0].items[0].request
  expect(request.url).toContain('folder_key=folder-value')
  expect(request.auth.mode).toBe('none')
})

it('prepares the same URLs and encoding settings for Bruno files and JSON', () => {
  const collection = new BrunoOpenApiConverter().convert({
    openapi: '3.0.3',
    info: { title: 'Paths', version: '1' },
    paths: {
      '/users/{id}:cancel': {
        get: {
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'OK' } }
        }
      }
    }
  } as any)
  const plugin = new BrunoPlugin()
  const files = (plugin.export(clone(collection), { format: 'bruno' }).data as any).files
  const bundle = plugin.export(clone(collection), { format: 'bruno-json' }).data as any
  const findRequest = (items: any[]): any => {
    for (const item of items) {
      if (item.type === 'http-request') return item
      if (item.items) {
        const found = findRequest(item.items)
        if (found) return found
      }
    }
  }
  const request = findRequest(bundle.items)
  const file = Object.entries(files).find(
    ([name]) => name.endsWith('.bru') && !name.endsWith('folder.bru') && name !== 'collection.bru'
  )
  if (!file) throw new Error('Missing request file')
  const parsed = bruToJsonV2(file[1] as string) as any
  const method = parsed[request.request.method.toLowerCase()] || parsed.http
  expect(method.url).toBe(request.request.url)
  expect(parsed.settings?.encodeUrl).toBe(request.settings?.encodeUrl)
  expect(request.settings?.encodeUrl).toBe(false)
})
