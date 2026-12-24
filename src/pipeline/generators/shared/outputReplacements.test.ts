import { enrichmentFixture } from '../../../__tests__/testUtils/enrichmentFixtures'
import { replaceOutput } from './outputReplacements'

it('applies raw replacements before Portman replacements', () => {
  const { collection } = enrichmentFixture()
  collection.metadata.rawReplacements = [{ searchFor: 'a', replaceWith: 'b' }]
  collection.metadata.replacements = [{ searchFor: 'b', replaceWith: 'c' }]
  expect(replaceOutput({ value: 'a' }, collection)).toEqual({ value: 'c' })
})
