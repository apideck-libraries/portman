import { generateIntegrations } from './generateIntegrations'
import { createVariationBuilder } from '../variations/createVariationBuilder'
import { enrichmentFixture, fixtureDocument } from '../../../__tests__/testUtils/enrichmentFixtures'
it('creates an integration flow from the referenced operation', () => {
  const { collection, op } = enrichmentFixture()
  const config = {
    tests: {
      integrationTests: [
        {
          name: 'Flow',
          operations: [
            { openApiOperationId: 'updateUser', variations: [{ name: 'Step 1', tests: {} }] }
          ]
        }
      ]
    }
  }
  generateIntegrations(
    collection,
    [op],
    config,
    createVariationBuilder(collection, config, fixtureDocument)
  )
  expect(collection.collection.items?.[1]).toMatchObject({
    info: { name: 'Integration Tests' },
    items: [
      {
        info: { name: 'Flow' },
        items: [expect.objectContaining({ info: expect.objectContaining({ name: 'Step 1' }) })]
      }
    ]
  })
})

it('rejects unknown integration operations', () => {
  const { collection } = enrichmentFixture()
  const config = {
    tests: {
      integrationTests: [
        { name: 'Flow', operations: [{ openApiOperationId: 'missing', variations: [] }] }
      ]
    }
  }
  expect(() =>
    generateIntegrations(
      collection,
      [],
      config,
      createVariationBuilder(collection, config, fixtureDocument)
    )
  ).toThrow('Unknown integration operation: missing')
})
