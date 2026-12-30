import { Portman } from '../../Portman'
import type { BrunoArtifact } from '../generators/bruno'

it('propagates server overrides and exports embedded path defaults', async () => {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Regions', version: '1' },
    servers: [{ url: 'https://{region}.example.com', variables: { region: { default: 'us' } } }],
    paths: {
      '/items/{id}:cancel': {
        post: {
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string', example: '42' } }
          ],
          responses: { '200': { description: 'OK' } }
        }
      },
      '/files/{name}.{ext}': {
        get: {
          parameters: ['name', 'ext'].map(name => ({
            name,
            in: 'path',
            required: true,
            schema: { type: 'string', example: name }
          })),
          responses: { '200': { description: 'OK' } }
        }
      }
    }
  } as any)
  portman.convert()
  portman.enrich({ globals: { collectionVariables: { region: 'eu' } } })
  const fetcher = jest.fn(async (_url: URL | RequestInfo) => new Response(null, { status: 200 }))
  const report = await portman.execute({ fetch: fetcher as typeof fetch })
  expect(report.summary.failed).toBe(0)
  expect(fetcher.mock.calls.map(call => String(call[0]))).toEqual([
    'https://eu.example.com/items/42:cancel',
    'https://eu.example.com/files/name.ext'
  ])
  const postman = portman.export({ format: 'postman' }).data as any
  expect(postman.variable).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ key: 'region', value: 'eu' }),
      expect.objectContaining({ key: 'id', value: '42' }),
      expect.objectContaining({ key: 'name', value: 'name' }),
      expect.objectContaining({ key: 'ext', value: 'ext' })
    ])
  )
  const bruno = portman.export({ format: 'bruno' }).data as BrunoArtifact
  expect(Object.values(bruno.files).some(file => /region:\s*eu/.test(file))).toBe(true)
  const http = portman.export({ format: 'http' }).data as string
  expect(http).toContain('@region = eu')
})
