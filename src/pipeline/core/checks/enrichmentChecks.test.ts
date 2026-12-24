import { enrichCollection } from '../enrich'
import { CollectionPipeline } from '../../pipeline'
import { enrichmentFixture, fixtureDocument } from '../../../__tests__/testUtils/enrichmentFixtures'

it('records all configured variable sources independently', () => {
  const { collection } = enrichmentFixture()
  const enriched = enrichCollection(collection, {
    assignVariables: [
      {
        requestId: 'req_1',
        collectionVariables: [
          {
            name: 'saved',
            requestBodyProp: 'name',
            responseBodyProp: 'id',
            responseHeaderProp: 'Location',
            value: 0
          }
        ]
      }
    ]
  })
  expect(enriched.operations.req_1.variableAssignments.map(value => value.source)).toEqual([
    'request.body',
    'response.body',
    'response.header',
    'value'
  ])
})

it('preserves extended scripts when includeTests is false', () => {
  const { collection } = enrichmentFixture()
  const enriched = enrichCollection(
    collection,
    {
      tests: {
        contractTests: [{ openApiOperationId: 'updateUser', statusSuccess: { enabled: true } }],
        extendTests: [{ openApiOperationId: 'updateUser', tests: ['console.log(1)'] }]
      }
    },
    fixtureDocument,
    false
  )
  expect(enriched.operations.req_1.assertions).toEqual([])
  expect(enriched.operations.req_1.scripts).toEqual([
    expect.objectContaining({ phase: 'tests', code: 'console.log(1)' })
  ])
})

it.each(['content', 'extended'] as const)('bundles %s checks with contract tests', kind => {
  const pipeline = new CollectionPipeline()
  pipeline.loadOpenApi(fixtureDocument)
  pipeline.convert()
  pipeline.enrich({
    tests:
      kind === 'content'
        ? {
            contentTests: [
              { openApiOperationId: 'updateUser', responseBodyTests: [{ key: 'id', value: 42 }] }
            ]
          }
        : { extendTests: [{ openApiOperationId: 'updateUser', tests: ['console.log(1)'] }] }
  })
  pipeline.bundleContractTests()
  expect(pipeline.getPortmanCollection()!.collection.items?.[0]).toMatchObject({
    info: { name: 'Contract Tests' }
  })
})
