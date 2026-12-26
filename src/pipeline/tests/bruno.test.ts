import http from 'http'
import os from 'os'
import path from 'path'
import fs from '../../utils/filesystem'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { Portman } from '../../Portman'
import { writeBrunoCollection } from '../generators/bruno'
import type { BrunoArtifact } from '../generators/bruno'

const execute = promisify(execFile)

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
