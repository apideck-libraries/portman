import fs from 'fs'
import os from 'os'
import path from 'path'
import { enrichmentFixture, fixtureDocument } from '../../__tests__/testUtils/enrichmentFixtures'
import { Portman } from '../../Portman'
import { renderAssertion, renderAssignment } from '../generators/shared/render'
import { BrunoPlugin } from '../generators/bruno'
import type { BrunoArtifact } from '../generators/bruno'
import { BrunoOpenApiConverter } from '../input/openapi'
import { requestAt } from '../core/model'
import { writeOpenCollection } from '../generators/opencollection/write'
import { safeFileSegment } from '../utils/safeFileSegment'
import { writeDirectoryArtifact } from '../utils/writeDirectoryArtifact'

it('defaults Bruno redirect following off and preserves explicit settings', () => {
  const collection = new BrunoOpenApiConverter().convert(fixtureDocument)
  const op = Object.values(collection.operations)[0]
  const item = requestAt(collection.collection, op.itemPath)
  const files = () =>
    Object.values(
      (new BrunoPlugin().export(collection, { format: 'bruno' }).data as BrunoArtifact).files
    )
  item.settings ||= {}
  delete item.settings.followRedirects
  expect(files().some(file => /followRedirects:\s*false/.test(file))).toBe(true)
  item.settings.followRedirects = true
  expect(files().some(file => /followRedirects:\s*true/.test(file))).toBe(true)
  item.settings.followRedirects = false
  expect(files().some(file => /followRedirects:\s*false/.test(file))).toBe(true)
})

it('warns about URL delimiters in embedded Bruno path values', () => {
  const collection = new BrunoOpenApiConverter().convert({
    openapi: '3.0.3',
    info: { title: 'Paths', version: '1' },
    paths: {
      '/files/{name}.txt': {
        get: {
          parameters: [
            {
              name: 'name',
              in: 'path',
              required: true,
              schema: { type: 'string', example: 'a/b?c' }
            }
          ],
          responses: { '200': { description: 'OK' } }
        }
      }
    }
  } as any)
  const result = new BrunoPlugin().export(collection, { format: 'bruno' })
  expect(result.report.issues).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ capability: 'bruno-embedded-path-encoding' })
    ])
  )
})

it('checks actual JSON bytes in Bruno, including scalar and null JSON', () => {
  const script = renderAssertion({ type: 'json', name: 'JSON' }, 'bruno')
  const run = (body: string) => {
    const test = (_name: string, fn: () => void) => fn()
    const expectValue = (value: unknown) => ({
      to: { equal: (expected: unknown) => expect(value).toBe(expected) }
    })
    new Function('res', 'test', 'expect', script)(
      { getDataBuffer: () => Buffer.from(body), getBody: () => body },
      test,
      expectValue
    )
  }
  for (const body of ['{"id":1}', '[]', '"hello"', 'null', '42'])
    expect(() => run(body)).not.toThrow()
  for (const body of ['<html>error</html>', '', '{']) expect(() => run(body)).toThrow()
})

it('preserves integration order in Bruno sequence numbers', () => {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Flow', version: '1' },
    servers: [{ url: 'https://example.invalid' }],
    paths: {
      '/items': { post: { operationId: 'create', responses: { '200': { description: 'OK' } } } },
      '/items/{id}': {
        get: {
          operationId: 'read',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'OK' } }
        }
      }
    }
  })
  portman.convert()
  portman.enrich({
    tests: {
      integrationTests: [
        {
          name: 'Flow',
          operations: [
            { openApiOperationId: 'create', variations: [{ name: 'Create', tests: {} }] },
            { openApiOperationId: 'read', variations: [{ name: 'Read', tests: {} }] }
          ]
        }
      ]
    }
  })
  const { files } = portman.export({ format: 'bruno' }).data as { files: Record<string, string> }
  expect(files['Integration Tests/Flow/Create.bru']).toMatch(/seq: 1/)
  expect(files['Integration Tests/Flow/Read.bru']).toMatch(/seq: 2/)
})

it('aliases invalid Bruno variable names and supports indexed extraction paths', () => {
  const collection = new BrunoOpenApiConverter().convert(fixtureDocument)
  const op = Object.values(collection.operations)[0]
  op.variableAssignments.push({
    name: 'a.data[0].id',
    source: 'response.body',
    path: 'a.data[0].id'
  })
  const result = new BrunoPlugin().export(collection, { format: 'bruno', compatibility: 'warn' })
  expect(result.report.issues).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ severity: 'warning', capability: 'variable-assignment' })
    ])
  )
  const files = (result.data as { files: Record<string, string> }).files
  expect(Object.values(files).join('\n')).toContain('a_data_0_id')
  const script = renderAssignment(
    { name: 'saved', source: 'response.body', path: 'a.data[0].id' },
    'bruno',
    false
  )
  const setVar = jest.fn()
  new Function('res', 'bru', script)({ getBody: () => ({ a: { data: [{ id: 7 }] } }) }, { setVar })
  expect(setVar).toHaveBeenCalledWith('saved', 7)
})

it('uses safe, distinct names and leaves no partial directory after a write failure', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'portman-artifact-'))
  try {
    const target = path.join(root, 'output')
    const long = 'é'.repeat(300)
    expect(Buffer.byteLength(safeFileSegment(long))).toBeLessThanOrEqual(180)
    expect(safeFileSegment(long)).not.toBe(safeFileSegment(long + 'x'))
    fs.mkdirSync(target)
    expect(() =>
      writeDirectoryArtifact(target, 'Test', directory => {
        fs.writeFileSync(path.join(directory, 'partial'), 'x')
        throw new Error('write failed')
      })
    ).toThrow('write failed')
    expect(fs.readdirSync(target)).toEqual([])
    expect(fs.readdirSync(root)).toEqual(['output'])
    const collection = new BrunoOpenApiConverter().convert(fixtureDocument).collection
    collection.items = [{ info: { type: 'folder', name: 'environments' }, items: [] }] as any
    writeOpenCollection(collection, target, 'directory')
    expect(fs.existsSync(path.join(target, 'environments_1', 'folder.yml'))).toBe(true)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

it('honors native redirect settings and can test a 302 response', async () => {
  const { collection, op } = enrichmentFixture()
  const item = collection.collection.items![0] as any
  item.settings = { followRedirects: false }
  op.assertions = [{ type: 'status', name: 'Redirect', code: 302 }]
  // Exercise the same native execution API with a mocked HTTP response.
  const { executePortmanCollection } = await import('../execution/nativeRunner')
  const fetcher = jest.fn(
    async () => new Response(null, { status: 302, headers: { location: '/next' } })
  )
  const report = await executePortmanCollection(collection, {
    variables: { baseUrl: 'https://example.invalid' },
    fetch: fetcher as typeof fetch
  })
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(report.requests[0].status).toBe(302)
  expect(report.requests[0].assertions[0].passed).toBe(true)
})

it('returns cross-origin redirects without following them by default', async () => {
  const { collection, op } = enrichmentFixture()
  op.assertions = [{ type: 'status', name: 'Redirect', code: 302 }]
  const { executePortmanCollection } = await import('../execution/nativeRunner')
  const fetcher = jest.fn(
    async () => new Response(null, { status: 302, headers: { location: 'https://other.invalid/' } })
  )
  const report = await executePortmanCollection(collection, {
    variables: { baseUrl: 'https://example.invalid' },
    fetch: fetcher as typeof fetch
  })
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(report.requests[0].status).toBe(302)
  expect(report.requests[0].assertions[0].passed).toBe(true)
})

it('follows same-origin redirects when explicitly enabled', async () => {
  const { collection, op } = enrichmentFixture()
  op.assertions = [{ type: 'status', name: 'OK', code: 200 }]
  const { executePortmanCollection } = await import('../execution/nativeRunner')
  const fetcher = jest
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: '/next' } }))
    .mockResolvedValueOnce(new Response(null, { status: 200 }))
  const report = await executePortmanCollection(collection, {
    variables: { baseUrl: 'https://example.invalid' },
    followRedirects: true,
    fetch: fetcher as typeof fetch
  })
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(report.requests[0].assertions[0].passed).toBe(true)
})

it('allows a native redirect default overridden by request settings', async () => {
  const { collection, op } = enrichmentFixture()
  const item = collection.collection.items![0] as any
  const { executePortmanCollection } = await import('../execution/nativeRunner')
  const fetcher = jest
    .fn()
    .mockImplementationOnce(
      async () => new Response(null, { status: 302, headers: { location: '/next' } })
    )
    .mockImplementation(async () => new Response(null, { status: 200 }))
  const options = {
    variables: { baseUrl: 'https://example.invalid' },
    fetch: fetcher as typeof fetch
  }
  op.assertions = []
  await executePortmanCollection(collection, { ...options, followRedirects: false })
  expect(fetcher).toHaveBeenCalledTimes(1)
  fetcher.mockClear()
  fetcher.mockImplementationOnce(
    async () => new Response(null, { status: 302, headers: { location: '/next' } })
  )
  item.settings = { followRedirects: true }
  await executePortmanCollection(collection, { ...options, followRedirects: false })
  expect(fetcher).toHaveBeenCalledTimes(2)
})
