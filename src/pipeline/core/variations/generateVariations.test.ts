import { generateVariations } from './generateVariations'
import { createVariationBuilder } from './createVariationBuilder'
import { matches } from '../selectors'
import { enrichmentFixture, fixtureDocument } from '../../../__tests__/testUtils/enrichmentFixtures'
it('groups generated variations under the variation folder', () => {
  const { collection, op } = enrichmentFixture()
  const config = {
    tests: {
      variationTests: [
        { openApiOperationId: 'updateUser', variations: [{ name: 'Invalid', tests: {} }] }
      ]
    }
  }
  generateVariations(
    collection,
    config,
    selector => [op].filter(candidate => matches(candidate, selector)),
    createVariationBuilder(collection, config, fixtureDocument)
  )
  expect(collection.collection.items?.[1]).toMatchObject({
    info: { name: 'Variation Tests' },
    items: [
      {
        items: [
          expect.objectContaining({
            info: expect.objectContaining({ name: 'Update user[Invalid]' })
          })
        ]
      }
    ]
  })
  expect(Object.values(collection.operations)).toHaveLength(2)
})
