import os from 'os'
import path from 'path'
import fs from '../../utils/filesystem'
import { Portman } from '../../Portman'
import { enrichmentFixture, fixtureDocument } from '../../__tests__/testUtils/enrichmentFixtures'
import { enrichCollection } from '../core/enrich'
import { clone, requestAt } from '../core/model'
import { createSchemaValidator } from '../core/schemaValidator'

it('keeps variation body overwrites after selecting contract request media', () => {
  const { collection, op } = enrichmentFixture()
  const result = enrichCollection(
    collection,
    {
      tests: {
        variationTests: [
          {
            openApiOperationId: 'updateUser',
            openApiRequest: 'application/json',
            variations: [
              {
                name: 'Invalid name',
                overwrites: { overwriteRequestBody: [{ key: 'name', value: '' }] },
                tests: { contractTests: [{ statusSuccess: { enabled: true } }] }
              }
            ]
          }
        ]
      }
    },
    fixtureDocument
  )
  const variation = Object.values(result.operations).find(
    candidate => candidate.requestId !== op.requestId
  )!
  const body = requestAt(result.collection, variation.itemPath).http!.body as any
  expect(JSON.parse(body.data)).toEqual({ name: '' })
})

it('preserves explicit query overwrites after global replacements', () => {
  const { collection } = enrichmentFixture()
  const result = enrichCollection(
    collection,
    {
      globals: { valueReplacements: { '5': '{{limit}}' } },
      overwrites: [
        {
          openApiOperationId: 'updateUser',
          overwriteRequestQueryParams: [{ key: 'limit', value: '5' }]
        }
      ]
    },
    fixtureDocument
  )
  const op = Object.values(result.operations)[0]
  expect(requestAt(result.collection, op.itemPath).http!.params).toEqual(
    expect.arrayContaining([expect.objectContaining({ name: 'limit', value: '5' })])
  )
})

function twoOperations() {
  const { collection, op } = enrichmentFixture()
  const second = clone(requestAt(collection.collection, op.itemPath))
  second.info = { name: 'Read user', type: 'http' }
  second.http!.method = 'GET'
  collection.collection.items!.push(second)
  collection.operations.read = {
    requestId: 'read',
    itemPath: [1],
    source: { operationId: 'readUser', method: 'GET', path: '/users/{id}' },
    assertions: [],
    variableAssignments: [],
    scripts: []
  }
  const document = clone(fixtureDocument) as any
  document.paths['/users/{id}'].post.responses = { '201': { description: 'Created' } }
  document.paths['/users/{id}'].get = {
    operationId: 'readUser',
    responses: { '200': { description: 'OK' } }
  }
  return { collection, document }
}

it('keeps integration steps in configured order when operations are sorted', () => {
  const { collection, document } = twoOperations()
  const result = enrichCollection(
    collection,
    {
      globals: { orderOfOperations: ['GET::/users/{id}', 'POST::/users/{id}'] },
      tests: {
        integrationTests: [
          {
            name: 'Create then read',
            operations: [
              { openApiOperationId: 'updateUser', variations: [{ name: 'Create', tests: {} }] },
              { openApiOperationId: 'readUser', variations: [{ name: 'Read', tests: {} }] }
            ]
          }
        ]
      }
    },
    document
  )
  const root = result.collection.items!.find(
    (item: any) => item.info?.name === 'Integration Tests'
  ) as any
  expect(root.items[0].items.map((item: any) => item.info.name)).toEqual(['Create', 'Read'])
  for (const op of Object.values(result.operations))
    expect(requestAt(result.collection, op.itemPath).http).toBeDefined()
})

it('accepts OpenAPI nullable without type during schema validation', () => {
  const { ajv, normalized } = createSchemaValidator({
    type: 'object',
    properties: {
      anything: { nullable: true },
      label: { type: 'string', nullable: true }
    }
  })
  const validate = ajv.compile(normalized)
  expect(validate({ anything: null, label: null })).toBe(true)
  expect(validate({ anything: 12, label: 'ok' })).toBe(true)
  expect(validate({ label: 12 })).toBe(false)
})

it('continues a multi-operation contract test when one response does not match', () => {
  const { collection, document } = twoOperations()
  const result = enrichCollection(
    collection,
    {
      tests: {
        contractTests: [
          {
            openApiOperation: '*::/users/*',
            openApiResponse: '201',
            statusCode: { enabled: true }
          }
        ]
      }
    },
    document
  )
  expect(result.operations.req_1.assertions).toHaveLength(1)
  expect(result.operations.read.assertions).toHaveLength(0)
  expect(result.metadata.issues).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ capability: 'contract-response', requestId: 'read' })
    ])
  )
})

it('matches legacy when a query overwrite follows a global value replacement', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-replacement-order-'))
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
  try {
    const spec = {
      openapi: '3.0.3',
      info: { title: 'Query order', version: '1' },
      servers: [{ url: 'https://example.com' }],
      paths: {
        '/items': {
          get: {
            operationId: 'listItems',
            parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer', default: 1 } }],
            responses: { '200': { description: 'OK' } }
          }
        }
      }
    }
    const config = {
      version: 1,
      globals: { valueReplacements: { '5': '{{limit}}' } },
      overwrites: [
        {
          openApiOperationId: 'listItems',
          overwriteRequestQueryParams: [{ key: 'limit', value: '5' }]
        }
      ]
    }
    const local = path.join(dir, 'spec.json')
    const configPath = path.join(dir, 'config.json')
    await fs.writeJson(local, spec)
    await fs.writeJson(configPath, config)
    for (const method of ['run', 'runOpenCollection'] as const) {
      const output = path.join(dir, method + '.json')
      const portman = new Portman({
        oaLocal: local,
        portmanConfigPath: configPath,
        output,
        runNewman: false,
        syncPostman: false,
        includeTests: false
      })
      await portman[method]()
      const collection = await fs.readJson(output)
      const request = collection.item[0].item?.[0]?.request || collection.item[0].request
      expect(request.url.query.find((entry: any) => entry.key === 'limit')?.value).toBe('5')
    }
  } finally {
    log.mockRestore()
    await fs.remove(dir)
  }
})
