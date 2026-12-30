import http from 'http'
import os from 'os'
import path from 'path'
import fs from '../../utils/filesystem'
import { execFile } from 'child_process'
import { promisify } from 'util'
import YAML from 'yaml'
import { Portman } from '../../Portman'
import {
  CompatibilityError,
  CollectionPipeline,
  PostmanPlugin,
  renderAssertion,
  validateOpenCollection,
  writeOpenCollection
} from '..'
import type { OpenApiDocument } from '../core/model'

const exec = promisify(execFile)
const document = (baseUrl = 'http://localhost:1234'): OpenApiDocument => ({
  openapi: '3.0.3',
  info: { title: 'Users API', version: '1.0.0' },
  servers: [{ url: baseUrl }],
  paths: {
    '/users/{id}': {
      get: {
        operationId: 'getUser',
        summary: 'Get user',
        tags: ['Users'],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', example: '42' } }
        ],
        responses: {
          '200': {
            description: 'OK',
            headers: { 'X-Request-Id': { required: true, schema: { type: 'string' } } },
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

const config = {
  tests: {
    contractTests: [
      {
        openApiOperationId: 'getUser',
        statusSuccess: { enabled: true },
        statusCode: { enabled: true },
        contentType: { enabled: true },
        jsonBody: { enabled: true },
        schemaValidation: { enabled: true },
        headersPresent: { enabled: true },
        responseTime: { enabled: true, maxMs: 10000 }
      }
    ],
    contentTests: [{ openApiOperationId: 'getUser', responseBodyTests: [{ key: 'id', value: 42 }] }]
  },
  assignVariables: [
    {
      openApiOperationId: 'getUser',
      collectionVariables: [{ name: 'userId', responseBodyProp: 'id' }]
    }
  ]
}

describe('OpenCollection pipeline', () => {
  it('keeps the input and conversion unchanged across independent enrichments', () => {
    const source = document()
    const original = JSON.stringify(source)
    const portman = new Portman()
    portman.loadOpenApi(source)
    const base = portman.convert()
    expect(Object.values(base.operations)[0].source).toEqual({
      operationId: 'getUser',
      method: 'GET',
      path: '/users/{id}'
    })
    const enriched = portman.enrich(config)
    expect(Object.values(enriched.operations)[0].assertions).toHaveLength(9)
    expect(portman.getOpenCollection()).toEqual(base.collection)
    expect(JSON.stringify(source)).toBe(original)
    expect(Object.values(portman.enrich({}).operations)[0].assertions).toHaveLength(0)
    expect(Object.values(enriched.operations)[0].assertions).toHaveLength(9)
  })

  it('accepts direct input and rejects contract checks without a source document', () => {
    const portman = new Portman()
    portman.loadOpenApi(document())
    const base = portman.convert()
    portman.loadOpenCollection(base.collection)
    expect(() => portman.enrich(config)).toThrow('OpenAPI is required')
    expect(() => portman.enrich({})).not.toThrow()
    expect(portman.getOpenApi()).toBeUndefined()
    const sources = Object.fromEntries(
      Object.values(base.operations).map(op => [op.requestId, op.source!])
    )
    portman.loadOpenCollection(base.collection, sources, document())
    expect(Object.values(portman.enrich(config).operations)[0].assertions).toHaveLength(9)
  })

  it('supports request selectors for direct collections and keeps identity after variations', () => {
    const portman = new Portman()
    portman.loadOpenApi(document())
    const base = portman.convert({ folderStrategy: 'None' })
    const id = Object.keys(base.operations)[0]
    portman.loadOpenCollection(base.collection)
    const enriched = portman.enrich({
      tests: {
        contentTests: [
          {
            requestId: id,
            responseBodyTests: [{ key: 'id', value: 42, assert: '..to.be.a("number")' }]
          }
        ]
      }
    })
    expect(enriched.operations[id].assertions).toHaveLength(3)
    expect(JSON.stringify(portman.export({ format: 'postman' }).data)).toContain('to.be.a(')
  })

  it('validates formats and OpenAPI exclusive bounds without external runtime dependencies', () => {
    const code = renderAssertion(
      {
        type: 'json-schema',
        name: 'schema',
        schema: {
          type: 'object',
          required: ['email', 'age'],
          properties: {
            email: { type: 'string', format: 'email' },
            age: { type: 'number', minimum: 18, exclusiveMinimum: true }
          }
        }
      },
      'postman'
    )
    const run = (body: unknown) => {
      const pm = {
        response: { json: () => body },
        test: (_name: string, fn: () => void) => fn(),
        expect: (actual: unknown) => ({
          to: {
            equal: (expected: unknown) => {
              if (actual !== expected) throw new Error('Schema mismatch')
            }
          }
        })
      }
      new Function('pm', code)(pm)
    }
    expect(() => run({ email: 'a@example.com', age: 19 })).not.toThrow()
    expect(() => run({ email: 'invalid', age: 19 })).toThrow('Schema mismatch')
    expect(() => run({ email: 'a@example.com', age: 18 })).toThrow('Schema mismatch')
  })

  it('reports unsupported converter options and honors base URL overrides', () => {
    const portman = new Portman()
    portman.loadOpenApi(document())
    const base = portman.convert({ parametersResolution: 'Unknown' }, 'https://override.example')
    expect(base.collection.request?.variables?.find(v => v.name === 'baseUrl')?.value).toBe(
      'https://override.example'
    )
    expect(
      base.collection.config?.environments?.[0].variables?.find(v => v.name === 'baseUrl')
    ).toMatchObject({ value: 'https://override.example' })
    portman.enrich({})
    expect(portman.export({ format: 'postman' }).report.issues).toEqual([
      expect.objectContaining({ severity: 'warning', capability: 'converter-option' })
    ])
  })

  it('bundles contract requests without losing their identities and supports custom plugins', () => {
    const pipeline = new CollectionPipeline()
    pipeline.loadOpenApi(document())
    pipeline.convert()
    pipeline.enrich(config)
    pipeline.bundleContractTests()
    const enriched = pipeline.getPortmanCollection()!
    expect(enriched.collection.items?.[0]).toMatchObject({ info: { name: 'Contract Tests' } })
    const op = Object.values(enriched.operations)[0]
    expect(op.itemPath.length).toBeGreaterThan(1)
    pipeline.registerOutputPlugin('summary', {
      export: collection => ({
        data: Object.keys(collection.operations),
        report: { issues: [], omittedAssertions: [] }
      })
    })
    expect(pipeline.export({ format: 'summary' }).data).toEqual([op.requestId])
    expect(() => pipeline.export({ format: 'unknown' })).toThrow('Unknown output format')
    expect(() => pipeline.export({ format: 'postman' })).not.toThrow()
  })

  it('generates fuzz variations from request schemas', () => {
    const source: any = document()
    source.paths['/users/{id}'].post = {
      operationId: 'createUser',
      requestBody: {
        content: {
          'application/json': {
            example: { name: 'Alice', age: 20 },
            schema: {
              type: 'object',
              required: ['name'],
              properties: {
                name: { type: 'string', minLength: 2 },
                age: { type: 'integer', minimum: 18 }
              }
            }
          }
        }
      },
      responses: { '201': { description: 'Created' } }
    }
    const portman = new Portman()
    portman.loadOpenApi(source)
    portman.convert()
    const result = portman.enrich({
      tests: {
        variationTests: [
          {
            openApiOperationId: 'createUser',
            variations: [
              {
                name: 'invalid',
                tests: {},
                fuzzing: [
                  {
                    requestBody: [
                      {
                        requiredFields: { enabled: true },
                        minimumNumberFields: { enabled: true },
                        minLengthFields: { enabled: true }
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
      Object.values(result.operations).filter(op => op.requestId.startsWith('variation_'))
    ).toHaveLength(3)
    expect(() => portman.export({ format: 'postman' })).not.toThrow()
  })

  it('applies nested variation tests and inherited response selection', () => {
    const portman = new Portman()
    portman.loadOpenApi(document())
    portman.convert()
    const enriched = portman.enrich({
      tests: {
        variationTests: [
          {
            openApiOperationId: 'getUser',
            openApiResponse: '200::application/json',
            variations: [
              {
                name: 'check',
                tests: {
                  contractTests: [{ statusCode: { enabled: true } }],
                  contentTests: [{ responseBodyTests: [{ key: 'id', value: 42 }] }],
                  extendTests: [{ tests: ['console.log("variation")'] }]
                }
              }
            ]
          }
        ]
      }
    })
    const variation = Object.values(enriched.operations).find(op =>
      op.requestId.startsWith('variation_')
    )!
    expect(variation.assertions).toHaveLength(3)
    expect(variation.scripts).toHaveLength(1)
  })

  it('supports OpenAPI 3.1 schemas and expands wildcard response variations', () => {
    const source: OpenApiDocument = {
      openapi: '3.1.0',
      info: { title: 'Modern API', version: '1' },
      paths: {
        '/values': {
          get: {
            operationId: 'values',
            responses: {
              '200': {
                description: 'OK',
                content: { 'application/json': { schema: { type: ['object', 'null'] } } }
              },
              '400': {
                description: 'Bad request',
                content: { 'application/json': { schema: { type: 'object' } } }
              },
              '404': {
                description: 'Missing',
                content: { 'application/json': { schema: { type: 'object' } } }
              }
            }
          }
        }
      }
    }
    const portman = new Portman()
    portman.loadOpenApi(source)
    portman.convert()
    const result = portman.enrich({
      tests: {
        contractTests: [{ openApiOperationId: 'values', schemaValidation: { enabled: true } }],
        variationTests: [
          {
            openApiOperationId: 'values',
            openApiResponse: '4*::application/*',
            variations: [
              { name: 'failure', tests: { contractTests: [{ statusCode: { enabled: true } }] } }
            ]
          }
        ]
      }
    })
    expect(
      Object.values(result.operations).filter(op => op.requestId.startsWith('variation_'))
    ).toHaveLength(2)
    expect(() => portman.export({ format: 'postman' })).not.toThrow()
  })

  it('reports unsupported assertions in strict and explicit warn modes', () => {
    const portman = new Portman()
    portman.loadOpenApi(document())
    portman.convert()
    const enriched = portman.enrich(config)
    Object.values(enriched.operations)[0].assertions.push({
      type: 'json-schema',
      name: 'Broken schema',
      schema: { $ref: '#/missing' }
    })
    const plugin = new PostmanPlugin()
    expect(() => plugin.export(enriched, { format: 'postman' })).toThrow(CompatibilityError)
    const result = plugin.export(enriched, { format: 'postman', compatibility: 'warn' })
    expect(result.report.omittedAssertions).toEqual([
      { requestId: expect.any(String), name: 'Broken schema' }
    ])
    expect(result.report.issues[0].severity).toBe('warning')
  })

  it('maps advanced authentication and preserves Postman-only settings explicitly', () => {
    const portman = new Portman()
    portman.loadOpenApi(document())
    portman.convert()
    portman.enrich({
      overwrites: [
        {
          openApiOperationId: 'getUser',
          overwriteRequestSecurity: {
            digest: [
              { key: 'username', value: 'alice' },
              { key: 'password', value: 'secret' }
            ]
          }
        }
      ]
    })
    const collection = portman.export({ format: 'opencollection' }).data as any
    const findHttp = (items: any[]): any =>
      items.flatMap(item => (item.items ? [findHttp(item.items)] : [item.http])).find(Boolean)
    expect(findHttp(collection.items).auth).toEqual({
      type: 'digest',
      username: 'alice',
      password: 'secret'
    })

    portman.enrich({
      overwrites: [
        {
          openApiOperationId: 'getUser',
          overwriteRequestSecurity: {
            oauth2: [
              { key: 'grant_type', value: 'client_credentials' },
              { key: 'clientId', value: 'client' },
              { key: 'clientSecret', value: 'secret' },
              { key: 'accessToken', value: 'token' }
            ]
          }
        }
      ]
    })
    const postman = portman.export({ format: 'postman' }).data as any
    const findRequest = (items: any[]): any =>
      items.flatMap(item => (item.item ? [findRequest(item.item)] : [item.request])).find(Boolean)
    const auth = findRequest(postman.item).auth
    expect(auth.type).toBe('oauth2')
    expect(auth.oauth2).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'grant_type', value: 'client_credentials' }),
        expect.objectContaining({ key: 'accessToken', value: 'token' })
      ])
    )
    expect(() => portman.export({ format: 'opencollection' })).toThrow(CompatibilityError)
  })

  it('reports generated assertions removed by a custom test overwrite', () => {
    const portman = new Portman()
    portman.loadOpenApi(document())
    portman.convert()
    portman.enrich({
      tests: {
        contractTests: [{ openApiOperationId: 'getUser', statusSuccess: { enabled: true } }],
        extendTests: [
          { openApiOperationId: 'getUser', overwrite: true, tests: ['console.log("custom")'] }
        ]
      }
    })
    const result = portman.export({ format: 'postman' })
    expect(result.report.omittedAssertions).toHaveLength(1)
    expect(result.report.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ severity: 'warning', capability: 'custom-script' })
      ])
    )
  })

  it('executes generated checks in Newman and Bruno, including failing checks', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json', 'X-Request-Id': 'abc' })
      res.end(JSON.stringify({ id: 42 }))
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    const address = server.address() as { port: number }
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-pipeline-'))
    try {
      const portman = new Portman()
      portman.loadOpenApi(document('http://127.0.0.1:' + address.port))
      portman.convert()
      portman.enrich(config)
      const pm = portman.export({ format: 'postman' })
      const pmFile = path.join(dir, 'collection.json')
      await fs.writeJson(pmFile, pm.data)
      const newman = process.env.NEWMAN_TEST_BIN
      if (newman) {
        const pmResult = await exec(newman, ['run', pmFile, '--reporters', 'cli'], {
          maxBuffer: 8e6
        })
        expect(pmResult.stdout).toContain('Schema is valid')
      }
      const oc = portman.export({ format: 'opencollection', layout: 'directory' }).data as any
      validateOpenCollection(oc)
      const collectionDir = path.join(dir, 'bruno')
      writeOpenCollection(oc, collectionDir, 'directory')
      const bru = path.resolve('node_modules/.bin/bru')
      const bruResult = await exec(bru, ['run', '-r', '--env', 'Environment 1'], {
        cwd: collectionDir,
        maxBuffer: 8e6
      })
      expect(bruResult.stdout).toContain('Schema is valid')
      const bundled = portman.export({ format: 'opencollection', layout: 'bundled' }).data
      const bundleFile = path.join(dir, 'bundle.yml')
      writeOpenCollection(bundled as any, bundleFile, 'bundled')
      expect(YAML.parse(await fs.readFile(bundleFile, 'utf8'))).toEqual(bundled)

      portman.enrich({
        tests: {
          contractTests: [
            { openApiOperationId: 'getUser', statusCode: { enabled: true, code: 404 } }
          ]
        }
      })
      await fs.writeJson(pmFile, portman.export({ format: 'postman' }).data)
      if (newman) {
        await expect(exec(newman, ['run', pmFile, '--reporters', 'cli'])).rejects.toMatchObject({
          code: 1
        })
      }
      const failingDir = path.join(dir, 'bruno-failing')
      writeOpenCollection(
        portman.export({ format: 'opencollection' }).data as any,
        failingDir,
        'directory'
      )
      await expect(
        exec(bru, ['run', '-r', '--env', 'Environment 1'], { cwd: failingDir })
      ).rejects.toMatchObject({ code: 1 })
    } finally {
      await fs.remove(dir)
      await new Promise<void>((resolve, reject) =>
        server.close(error => (error ? reject(error) : resolve()))
      )
    }
  }, 120000)
})
