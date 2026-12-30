import { orderCollection } from './orderCollection'
import { enrichmentFixture } from '../../../__tests__/testUtils/enrichmentFixtures'
it('keeps request identities valid after sorting', () => {
  const { collection, op } = enrichmentFixture()
  const items = collection.collection.items!
  const original = items[0] as any
  const other = { ...original, info: { ...original.info, name: 'Other' } }
  items.unshift(other)
  op.itemPath = [1]
  orderCollection(collection, { orderOfOperations: ['POST::/users/*'] })
  expect(items[0]).toBe(original)
  expect(op.itemPath).toEqual([0])
})
