import { applyGlobals } from './applyGlobals'
import { enrichmentFixture } from '../../../__tests__/testUtils/enrichmentFixtures'
it('applies collection settings and replacement metadata', () => {
  const { collection, op } = enrichmentFixture()
  applyGlobals(collection, [op], {
    globals: {
      collectionVariables: { token: 'old' },
      keyValueReplacements: { token: 'new' },
      rawReplacements: [{ searchFor: 'a', replaceWith: 'b' }],
      portmanReplacements: [{ searchFor: 'b', replaceWith: 'c' }]
    }
  })
  expect(collection.collection.request?.variables).toEqual([{ name: 'token', value: 'new' }])
  expect(collection.metadata.rawReplacements).toEqual([{ searchFor: 'a', replaceWith: 'b' }])
  expect(collection.metadata.replacements).toEqual([{ searchFor: 'b', replaceWith: 'c' }])
})
