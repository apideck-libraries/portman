import http from 'http'
import os from 'os'
import path from 'path'
import fs from '../../utils/filesystem'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { Portman } from '../../Portman'
import { writeBrunoCollection } from '../generators/bruno'
import type { BrunoArtifact } from '../generators/bruno'
import { BrunoOpenApiConverter } from '../input/openapi'
import { BrunoPlugin } from '../generators/bruno'
import { requestAt } from '../core/model'

const execute = promisify(execFile)

it('sends Bruno query API keys for inherited and explicit auth without duplicating them', async () => {
  const seen: string[] = []
  const server = http.createServer((req, res) => {
    seen.push(req.url || '')
    res.end('OK')
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-bruno-keys-'))
  try {
    const port = (server.address() as { port: number }).port
    const collection = new BrunoOpenApiConverter().convert({
      openapi: '3.0.3',
      info: { title: 'Keys', version: '1' },
      servers: [{ url: 'http://127.0.0.1:' + port }],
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
      value: 'root-value',
      placement: 'query'
    }
    const root = Object.values(collection.operations).find(op => op.source?.path === '/root')!
    requestAt(collection.collection, root.itemPath).http!.auth = 'inherit'
    const local = Object.values(collection.operations).find(op => op.source?.path === '/local')!
    const http = requestAt(collection.collection, local.itemPath).http!
    http.auth = { type: 'apikey', key: 'local_key', value: 'local-value', placement: 'query' }
    http.params = [
      { type: 'query', name: 'local_key', value: 'old' },
      { type: 'query', name: 'local_key', value: 'older' }
    ]
    writeBrunoCollection(
      new BrunoPlugin().export(collection, { format: 'bruno' }).data as BrunoArtifact,
      dir
    )
    await execute(path.resolve('node_modules/.bin/bru'), ['run', '-r', '--env', 'Environment 1'], {
      cwd: dir
    })
    expect(seen.sort()).toEqual([
      '/local?local_key=local-value',
      '/public',
      '/root?api_key=root-value'
    ])
  } finally {
    await fs.remove(dir)
    await new Promise<void>((resolve, reject) =>
      server.close(error => (error ? reject(error) : resolve()))
    )
  }
}, 60000)

it('runs Bruno 302 checks without following the redirect', async () => {
  const seen: string[] = []
  const server = http.createServer((req, res) => {
    seen.push(req.url || '')
    res.writeHead(req.url === '/redirect' ? 302 : 200, { Location: '/destination' })
    res.end()
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-bruno-redirect-'))
  try {
    const port = (server.address() as { port: number }).port
    const collection = new BrunoOpenApiConverter().convert({
      openapi: '3.0.3',
      info: { title: 'Redirect', version: '1' },
      servers: [{ url: 'http://127.0.0.1:' + port }],
      paths: { '/redirect': { get: { responses: { '302': { description: 'Redirect' } } } } }
    } as any)
    Object.values(collection.operations)[0].assertions.push({
      type: 'status',
      name: 'Redirect',
      code: 302
    })
    writeBrunoCollection(
      new BrunoPlugin().export(collection, { format: 'bruno' }).data as BrunoArtifact,
      dir
    )
    await execute(path.resolve('node_modules/.bin/bru'), ['run', '-r', '--env', 'Environment 1'], {
      cwd: dir
    })
    expect(seen).toEqual(['/redirect'])
  } finally {
    await fs.remove(dir)
    await new Promise<void>((resolve, reject) =>
      server.close(error => (error ? reject(error) : resolve()))
    )
  }
}, 60000)

it('runs Bruno chains with generated names containing JSON path brackets', async () => {
  const seen: string[] = []
  const server = http.createServer((req, res) => {
    seen.push(req.url || '')
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ a: { data: [{ id: '42' }] } }))
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-bruno-vars-'))
  try {
    const port = (server.address() as { port: number }).port
    const collection = new BrunoOpenApiConverter().convert({
      openapi: '3.0.3',
      info: { title: 'Chain', version: '1' },
      servers: [{ url: 'http://127.0.0.1:' + port }],
      paths: {
        '/create': { get: { summary: 'Create', responses: { '200': { description: 'OK' } } } },
        '/read': { get: { summary: 'Read', responses: { '200': { description: 'OK' } } } },
        '/j/{id}:cancel': {
          get: {
            summary: 'Cancel',
            parameters: [
              { name: 'id', in: 'path', required: true, schema: { type: 'string', example: '42' } }
            ],
            responses: { '200': { description: 'OK' } }
          }
        },
        '/files/{name}.{ext}': {
          get: {
            summary: 'File',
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
    const operations = Object.values(collection.operations)
    const create = operations.find(op => op.source?.path === '/create')!
    const read = operations.find(op => op.source?.path === '/read')!
    create.variableAssignments.push({
      name: 'a.data[0].id',
      source: 'response.body',
      path: 'a.data[0].id'
    })
    requestAt(collection.collection, read.itemPath).http!.params = [
      { type: 'query', name: 'id', value: '{{a.data[0].id}}' }
    ]
    const result = new BrunoPlugin().export(collection, { format: 'bruno' })
    const files = (result.data as BrunoArtifact).files
    const file = Object.entries(files).find(([name]) => name.endsWith('File.bru'))?.[1]
    const cancel = Object.entries(files).find(([name]) => name.endsWith('Cancel.bru'))?.[1]
    expect(file).toContain('{{name}}.{{ext}}')
    expect(file).toContain('vars:pre-request')
    expect(cancel).toContain('{{id}}:cancel')
    expect(cancel).toContain('id: 42')
    writeBrunoCollection(result.data as BrunoArtifact, dir)
    const run = await execute(
      path.resolve('node_modules/.bin/bru'),
      ['run', '-r', '--env', 'Environment 1'],
      {
        cwd: dir
      }
    )
    expect({ seen, output: run.stdout.includes('use {{a_data_0_id}}') }).toEqual({
      seen: ['/create', '/read?id=42', '/j/42:cancel', '/files/name.ext'],
      output: true
    })
  } finally {
    await fs.remove(dir)
    await new Promise<void>((resolve, reject) =>
      server.close(error => (error ? reject(error) : resolve()))
    )
  }
}, 60000)

it('exports executable native Bruno files with generated checks', async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ id: 42 }))
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address() as { port: number }
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-native-bruno-'))
  try {
    const portman = new Portman()
    portman.loadOpenApi({
      openapi: '3.0.3',
      info: { title: 'Users', version: '1' },
      servers: [{ url: 'http://127.0.0.1:' + address.port }],
      paths: {
        '/users/{id}': {
          get: {
            operationId: 'getUser',
            parameters: [
              { name: 'id', in: 'path', required: true, schema: { type: 'string', example: '42' } }
            ],
            responses: {
              '200': {
                description: 'OK',
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      required: ['id'],
                      properties: { id: { type: 'integer' } }
                    }
                  }
                }
              }
            }
          }
        }
      }
    })
    portman.convert()
    portman.enrich({
      tests: {
        contractTests: [
          {
            openApiOperationId: 'getUser',
            statusSuccess: { enabled: true },
            statusCode: { enabled: true, code: 200 },
            schemaValidation: { enabled: true }
          }
        ]
      }
    })
    const result = portman.export({ format: 'bruno' })
    const artifact = result.data as BrunoArtifact
    expect(artifact.files['bruno.json']).toBeDefined()
    expect(
      Object.keys(artifact.files).some(name => name.endsWith('.bru') && name !== 'collection.bru')
    ).toBe(true)
    writeBrunoCollection(artifact, dir)
    const bru = path.resolve('node_modules/.bin/bru')
    const run = await execute(bru, ['run', '-r', '--env', 'Environment 1'], {
      cwd: dir,
      maxBuffer: 8e6
    })
    expect(run.stdout).toContain('Schema is valid')
    expect(run.stdout).toContain('[GET]::/users/:id - Response status code is 200')
    portman.enrich({
      tests: {
        contractTests: [{ openApiOperationId: 'getUser', statusCode: { enabled: true, code: 404 } }]
      }
    })
    const failing = path.join(dir, 'failing')
    writeBrunoCollection(portman.export({ format: 'bruno' }).data as BrunoArtifact, failing)
    await expect(
      execute(bru, ['run', '-r', '--env', 'Environment 1'], { cwd: failing })
    ).rejects.toMatchObject({ code: 1 })
  } finally {
    await fs.remove(dir)
    await new Promise<void>((resolve, reject) =>
      server.close(error => (error ? reject(error) : resolve()))
    )
  }
}, 60000)

it('preserves multiple Bruno scripts and rejects unsafe artifact paths', async () => {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Scripts', version: '1' },
    paths: { '/ping': { get: { responses: { '200': { description: 'OK' } } } } }
  })
  portman.convert()
  const collection = portman.getOpenCollection()!
  const findRequest = (items: any[]): any => {
    for (const item of items) {
      if (item.http) return item
      if (item.items) {
        const found = findRequest(item.items)
        if (found) return found
      }
    }
  }
  const request = findRequest(collection.items || [])
  request.runtime = {
    scripts: [
      { type: 'tests', code: 'test("first", () => expect(true).to.be.true);' },
      { type: 'tests', code: 'test("second", () => expect(true).to.be.true);' }
    ]
  }
  portman.loadOpenCollection(collection)
  portman.enrich({})
  const artifact = portman.export({ format: 'bruno' }).data as BrunoArtifact
  const content = Object.values(artifact.files).join('\n')
  expect(content).toContain('first')
  expect(content).toContain('second')
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-bruno-paths-'))
  try {
    expect(() => writeBrunoCollection({ files: { 'ok.bru': '', '../bad': '' } }, dir)).toThrow(
      'Invalid Bruno artifact path'
    )
    expect(await fs.readdir(dir)).toEqual([])
  } finally {
    await fs.remove(dir)
  }
})

it('rejects HTML in an exported Bruno JSON body check', async () => {
  let body = '{"id":42}'
  let contentType = 'application/json'
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': contentType })
    res.end(body)
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address() as { port: number }
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-bruno-json-'))
  try {
    const portman = new Portman()
    portman.loadOpenApi({
      openapi: '3.0.3',
      info: { title: 'JSON checks', version: '1' },
      servers: [{ url: 'http://127.0.0.1:' + address.port }],
      paths: {
        '/body': {
          get: {
            operationId: 'body',
            responses: {
              '200': {
                description: 'OK',
                content: { 'application/json': { schema: { type: 'object' } } }
              }
            }
          }
        }
      }
    })
    portman.convert()
    portman.enrich({
      tests: { contractTests: [{ openApiOperationId: 'body', jsonBody: { enabled: true } }] }
    })
    writeBrunoCollection(portman.export({ format: 'bruno' }).data as BrunoArtifact, dir)
    const bru = path.resolve('node_modules/.bin/bru')
    const options = { cwd: dir, maxBuffer: 8e6 }
    for (const json of ['{"id":42}', '"hello"', 'null']) {
      body = json
      try {
        await execute(bru, ['run', '-r', '--env', 'Environment 1'], options)
      } catch (error) {
        throw new Error('Bruno failed for ' + json + ': ' + (error as any).stdout)
      }
    }
    body = '<html>Bad gateway</html>'
    contentType = 'text/html'
    await expect(
      execute(bru, ['run', '-r', '--env', 'Environment 1'], options)
    ).rejects.toMatchObject({
      code: 1
    })
  } finally {
    await fs.remove(dir)
    await new Promise<void>((resolve, reject) =>
      server.close(error => (error ? reject(error) : resolve()))
    )
  }
}, 60000)
