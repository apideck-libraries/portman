import { createVariationBuilder } from './createVariationBuilder'
import { enrichmentFixture, fixtureDocument } from '../../../__tests__/testUtils/enrichmentFixtures'
it('creates an independent request with a stable source reference', () => {
  const { collection, op, http } = enrichmentFixture()
  const folder: any = { info: { name: 'Variations', type: 'folder' }, items: [] }
  collection.collection.items!.push(folder)
  const build = createVariationBuilder(collection, {}, fixtureDocument)
  build(
    op,
    {
      name: 'Changed',
      tests: {},
      overwrites: { overwriteRequestHeaders: [{ key: 'X-Test', value: 'new' }] }
    },
    folder,
    [1],
    {}
  )
  const variation = Object.values(collection.operations).find(candidate => candidate !== op)!
  expect(variation.source).toEqual(op.source)
  expect(variation.itemPath).toEqual([1, 0])
  expect(folder.items[0].http.headers[0].value).toBe('new')
  expect(http.headers?.[0].value).toBe('old')
})
