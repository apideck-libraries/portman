import Ajv from 'ajv'
import { loadOpenApiFile } from './loadOpenApi'
import { CollectionPipeline } from '../pipeline'
import { requestAt } from '../core/model'

it('validates recursive response schemas after loading with ignored circular references', async () => {
  const document = await loadOpenApiFile('__tests__/fixtures/circular-response-ref.yml', {
    ignoreCircularRefs: true
  })
  const pipeline = new CollectionPipeline()
  pipeline.loadOpenApi(document)
  pipeline.convert()
  const enriched = pipeline.enrich({
    version: 1,
    tests: {
      contractTests: [
        {
          openApiOperation: 'GET::/nodes',
          openApiResponse: '200::application/*',
          contentType: { enabled: true },
          jsonBody: { enabled: true },
          schemaValidation: { enabled: true }
        }
      ]
    }
  })
  const operation = Object.values(enriched.operations)[0]
  expect(operation.assertions.map(check => check.type)).toEqual(['header', 'json', 'json-schema'])
  expect(requestAt(enriched.collection, operation.itemPath).http?.headers).toEqual(
    expect.arrayContaining([expect.objectContaining({ name: 'Accept', value: 'application/json' })])
  )
  const assertion = operation.assertions.find(check => check.type === 'json-schema')
  if (!assertion || assertion.type !== 'json-schema') throw new Error('Missing schema check')
  expect(operation.skippedSchemaValidation).toBeUndefined()
  const validate = new Ajv({ strict: false }).compile(assertion.schema as object)
  expect(validate({ id: 'root', children: [{ id: 'child', children: [] }] })).toBe(true)
  expect(validate({ id: 'root', children: [{ id: 42 }] })).toBe(false)
})
