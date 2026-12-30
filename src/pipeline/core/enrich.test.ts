import { enrichCollection } from './enrich'
import { enrichmentFixture } from '../../__tests__/testUtils/enrichmentFixtures'

it('enriches a copy without changing the input collection', () => {
  const { collection, op } = enrichmentFixture()
  const enriched = enrichCollection(collection, {
    assignVariables: [
      { requestId: op.requestId, collectionVariables: [{ name: 'id', responseBodyProp: 'id' }] }
    ]
  })
  expect(enriched.operations[op.requestId].variableAssignments).toEqual([
    expect.objectContaining({ name: 'id', source: 'response.body', path: 'id' })
  ])
  expect(op.variableAssignments).toEqual([])
})

it('requires OpenAPI for contract tests when tests are enabled', () => {
  const { collection } = enrichmentFixture()
  const config = {
    tests: {
      contractTests: [{ openApiOperationId: 'updateUser', statusSuccess: { enabled: true } }]
    }
  }
  expect(() => enrichCollection(collection, config)).toThrow('OpenAPI is required')
  expect(() => enrichCollection(collection, config, undefined, false)).not.toThrow()
})
