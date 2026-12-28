import { BrunoOpenApiConverter } from '../../input/openapi'
import { fixtureDocument } from '../../../__tests__/testUtils/enrichmentFixtures'
import { BrunoPlugin } from './plugin'
import { bruToJsonV2 } from '@usebruno/lang'
import { clone } from '../../core/model'

it('generates Bruno collection files', () => {
  const collection = new BrunoOpenApiConverter().convert(fixtureDocument)
  const result = new BrunoPlugin().export(collection, { format: 'bruno' })
  const files = (result.data as { files: Record<string, string> }).files
  expect(files['bruno.json']).toBeDefined()
  expect(Object.keys(files).some(file => file.endsWith('.bru'))).toBe(true)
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
