import { enrichmentFixture } from '../../../__tests__/testUtils/enrichmentFixtures'
import { replaceOutput } from './outputReplacements'

it('applies raw replacements before Portman replacements', () => {
  const { collection } = enrichmentFixture()
  collection.metadata.rawReplacements = [{ searchFor: 'firstToken', replaceWith: 'secondToken' }]
  collection.metadata.replacements = [{ searchFor: 'secondToken', replaceWith: 'finalToken' }]
  expect(replaceOutput({ value: 'firstToken' }, collection)).toEqual({ value: 'finalToken' })
})

it('replaces serialized property names and escaped text', () => {
  const { collection } = enrichmentFixture()
  collection.metadata.rawReplacements = [{ searchFor: 'oldKey', replaceWith: 'newKey' }]
  collection.metadata.replacements = [{ searchFor: '"old"', replaceWith: '"new"' }]
  expect(replaceOutput({ oldKey: 'say "old"' }, collection)).toEqual({ newKey: 'say "new"' })
})
