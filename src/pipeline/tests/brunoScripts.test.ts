import http from 'http'
import os from 'os'
import path from 'path'
import { execFile } from 'child_process'
import { promisify } from 'util'
import fs from '../../utils/filesystem'
import { Portman } from '../../Portman'
import { writeBrunoCollection } from '../generators/bruno'
import type { BrunoArtifact } from '../generators/bruno'

const execute = promisify(execFile)

const document = (baseUrl = 'http://localhost:1234') => ({
  openapi: '3.0.3',
  info: { title: 'Scripts', version: '1' },
  servers: [{ url: baseUrl }],
  paths: {
    '/users': { get: { operationId: 'getUsers', responses: { '200': { description: 'OK' } } } }
  }
})

const config = {
  globals: {
    collectionPreRequestScripts: ['pm.variables.set("postman", "yes")'],
    scripts: [
      {
        type: 'before-request' as const,
        runtime: 'bruno' as const,
        code: 'bru.setVar("tenant", "demo")'
      }
    ]
  },
  operationScripts: [
    {
      openApiOperationId: 'getUsers',
      scripts: [
        {
          type: 'before-request' as const,
          runtime: 'bruno' as const,
          code: 'req.setHeader("X-Tenant", bru.getVar("tenant"))'
        }
      ]
    }
  ],
  operationPreRequestScripts: [
    { openApiOperationId: 'getUsers', scripts: ['pm.variables.set("request", "yes")'] }
  ]
}

it('keeps scripts scoped to their target runtime in both export formats', () => {
  const portman = new Portman()
  portman.loadOpenApi(document())
  portman.convert()
  const collection = portman.enrich(config)
  const op = Object.values(collection.operations)[0]
  expect(op.scripts.map(script => script.runtime)).toEqual(['postman', 'bruno'])
  expect(collection.metadata.globalScripts?.map(script => script.runtime)).toEqual([
    'postman',
    'bruno'
  ])

  const postman = portman.export({ format: 'postman' })
  const postmanText = JSON.stringify(postman.data)
  expect(postmanText).toContain('pm.variables.set')
  expect(postmanText).not.toContain('bru.setVar')
  expect(postmanText).not.toContain('req.setHeader')
  expect(postman.report.issues.some(issue => issue.capability === 'custom-script')).toBe(true)

  for (const format of ['opencollection', 'bruno', 'bruno-json']) {
    const result = portman.export({ format })
    const text = JSON.stringify(result.data)
    expect(text).toContain('bru.setVar')
    expect(text).toContain('req.setHeader')
    expect(text).not.toContain('pm.variables.set')
    expect(result.report.issues.some(issue => issue.capability === 'custom-script')).toBe(true)
  }
})

it('preserves the runtime target on variation scripts', () => {
  const portman = new Portman()
  portman.loadOpenApi(document())
  portman.convert()
  const collection = portman.enrich({
    tests: {
      integrationTests: [
        {
          name: 'Flow',
          operations: [
            {
              openApiOperationId: 'getUsers',
              variations: [
                {
                  name: 'step',
                  tests: {},
                  operationScripts: [
                    {
                      scripts: [
                        {
                          type: 'before-request',
                          runtime: 'bruno',
                          code: 'bru.setVar("step", "ready")'
                        }
                      ]
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    }
  })
  expect(
    Object.values(collection.operations)
      .flatMap(op => op.scripts)
      .map(script => script.runtime)
  ).toEqual(['bruno'])
  expect(JSON.stringify(portman.export({ format: 'bruno-json' }).data)).toContain('bru.setVar')
})

it('executes Bruno collection and request pre-request scripts in order', async () => {
  const seen: (string | undefined)[] = []
  const server = http.createServer((req, res) => {
    seen.push(req.headers['x-tenant'] as string | undefined)
    res.end('OK')
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-bruno-scripts-'))
  try {
    const port = (server.address() as { port: number }).port
    const portman = new Portman()
    portman.loadOpenApi(document('http://127.0.0.1:' + port))
    portman.convert()
    portman.enrich({
      globals: {
        scripts: config.globals.scripts
      },
      operationScripts: config.operationScripts
    })
    writeBrunoCollection(portman.export({ format: 'bruno' }).data as BrunoArtifact, dir)
    await execute(path.resolve('node_modules/.bin/bru'), ['run', '-r', '--env', 'Environment 1'], {
      cwd: dir
    })
    expect(seen).toEqual(['demo'])
  } finally {
    await fs.remove(dir)
    await new Promise<void>((resolve, reject) =>
      server.close(error => (error ? reject(error) : resolve()))
    )
  }
}, 60000)
