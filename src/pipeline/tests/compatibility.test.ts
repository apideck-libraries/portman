import { Collection } from 'postman-collection'
import legacyConverter from 'openapi-to-postmanv2'
import { Portman } from '../../Portman'
import { OpenApiParser } from '../../oas'
import type { OpenApiDocument } from '../core/model'

const source: OpenApiDocument = {
  openapi: '3.0.3',
  info: { title: 'Compatibility', version: '1' },
  servers: [{ url: 'https://api.example.com/v1' }],
  paths: {
    '/users/{id}': {
      get: {
        summary: 'Get user',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', example: '42' } },
          { name: 'limit', in: 'query', required: true, schema: { type: 'integer', example: 10 } }
        ],
        responses: { '200': { description: 'OK' } }
      }
    },
    '/users': {
      post: {
        summary: 'Create user',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              example: { name: 'Alice' },
              schema: { type: 'object', properties: { name: { type: 'string' } } }
            }
          }
        },
        responses: { '201': { description: 'Created' } }
      }
    }
  }
}

function requestStructure(data: unknown): unknown[] {
  const result: unknown[] = []
  new Collection(data as any).forEachItem(item => {
    const request = item.request
    const raw = request.body?.raw
    result.push({
      method: request.method,
      path: request.url.getPath(),
      query: request.url.query
        .all()
        .filter(param => !param.disabled)
        .map(param => [param.key, param.value]),
      // Cookie parameters are restored by the new converter and checked separately.
      headers: request.headers
        .all()
        .filter(header => !header.disabled && header.key.toLowerCase() !== 'cookie')
        .map(header => [header.key.toLowerCase(), header.value])
        .sort(),
      body: raw ? parseBody(raw) : null
    })
  })
  return result.sort((a: any, b: any) => (a.method + a.path).localeCompare(b.method + b.path))
}

function parseBody(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return raw.trim()
  }
}

function legacyCollection(
  document: OpenApiDocument,
  parametersResolution = 'Example'
): Promise<unknown> {
  return new Promise<unknown>((resolve, reject) => {
    legacyConverter.convertV2(
      { type: 'json', data: JSON.parse(JSON.stringify(document)) },
      {
        folderStrategy: 'Tags',
        parametersResolution
      },
      (error: Error | null, status: any) => {
        if (error || !status?.result) reject(error || new Error(status?.reason))
        else resolve(status.output[0].data)
      }
    )
  })
}

it('preserves the request structure of the legacy converter for representative operations', async () => {
  const legacy = await legacyCollection(source)
  const portman = new Portman()
  portman.loadOpenApi(source)
  portman.convert()
  portman.enrich({})
  expect(requestStructure(portman.export({ format: 'postman' }).data)).toEqual(
    requestStructure(legacy)
  )
})

it('matches legacy schema-based request values', async () => {
  const document: OpenApiDocument = {
    openapi: '3.0.3',
    info: { title: 'Schema examples', version: '1' },
    paths: {
      '/users': {
        post: {
          parameters: [
            {
              name: 'limit',
              in: 'query',
              required: true,
              example: 42,
              schema: { type: 'integer', default: 7 }
            },
            {
              name: 'filter',
              in: 'query',
              required: true,
              example: 'old',
              schema: { type: 'string', enum: ['active', 'inactive'] }
            }
          ],
          requestBody: {
            content: {
              'application/json': {
                example: { name: 'Example' },
                schema: {
                  type: 'object',
                  properties: {
                    name: { type: 'string', default: 'Default' },
                    age: { type: 'integer' },
                    active: { type: 'boolean' }
                  }
                }
              }
            }
          },
          responses: { '201': { description: 'Created' } }
        }
      }
    }
  }
  const legacy = await legacyCollection(document, 'Schema')
  const portman = new Portman()
  portman.loadOpenApi(document)
  portman.convert({ parametersResolution: 'Schema' })
  portman.enrich({})
  const normalizeEnum = (data: unknown): unknown => {
    const requests = requestStructure(data) as any[]
    for (const request of requests)
      for (const entry of request.query) {
        if (entry[0] === 'filter') {
          expect(['active', 'inactive']).toContain(entry[1])
          entry[1] = '<enum>'
        }
      }
    return requests
  }
  // The legacy converter randomly selects an enum member.
  expect(normalizeEnum(portman.export({ format: 'postman' }).data)).toEqual(normalizeEnum(legacy))
})

it.each([
  'oas3-no-operationid.yaml',
  'oas3-refs.yaml',
  'oas3-deepobject.yaml',
  'oas3-cookie-params.yaml',
  'oas3-xml.yaml',
  'oas3-oauth2.yaml',
  'swagger2-basic.yaml'
])('compares request structure with the legacy converter for %s', async fixture => {
  const parser = new OpenApiParser()
  await parser.convert({ inputFile: '__tests__/fixtures/openapi-upgrade/' + fixture })
  const legacy = await legacyCollection(parser.oas)
  const portman = new Portman()
  portman.loadOpenApi(parser.oas)
  portman.convert()
  portman.enrich({})
  const output = portman.export({ format: 'postman' }).data
  expect(requestStructure(output)).toEqual(requestStructure(legacy))
  if (fixture === 'oas3-cookie-params.yaml') {
    const cookies: string[] = []
    new Collection(output as any).forEachItem(item =>
      cookies.push(item.request.headers.get('Cookie'))
    )
    expect(cookies).toContain('session_id=sess_123456')
  }
})

it.each(['oas3-basic.yaml', 'oas31-jsonschema.yaml'])(
  'reports and repairs misplaced media fields in %s',
  async fixture => {
    const parser = new OpenApiParser()
    await parser.convert({ inputFile: '__tests__/fixtures/openapi-upgrade/' + fixture })
    const portman = new Portman()
    portman.loadOpenApi(parser.oas)
    portman.convert()
    portman.enrich({
      tests: { contractTests: [{ openApiOperation: '*::/*', schemaValidation: { enabled: true } }] }
    })
    const result = portman.export({ format: 'postman' })
    expect(result.report.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ severity: 'warning', capability: 'openapi-media-type' })
      ])
    )
    expect(
      Object.values(portman.getPortmanCollection()!.operations).some(op =>
        op.assertions.some(assertion => assertion.type === 'json-schema')
      )
    ).toBe(true)
  }
)
