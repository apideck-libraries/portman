import Ajv from 'ajv'
import { loadOpenApiFile } from './loadOpenApi'
import { CollectionPipeline } from '../pipeline'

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
      contractTests: [{ openApiOperation: 'GET::/nodes', schemaValidation: { enabled: true } }]
    }
  })
  const operation = Object.values(enriched.operations)[0]
  const assertion = operation.assertions.find(check => check.type === 'json-schema')
  if (!assertion || assertion.type !== 'json-schema') throw new Error('Missing schema check')
  expect(operation.skippedSchemaValidation).toBeUndefined()
  const validate = new Ajv({ strict: false }).compile(assertion.schema as object)
  expect(validate({ id: 'root', children: [{ id: 'child', children: [] }] })).toBe(true)
  expect(validate({ id: 'root', children: [{ id: 42 }] })).toBe(false)
})
