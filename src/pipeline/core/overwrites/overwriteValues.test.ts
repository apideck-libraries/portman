import { createValueExpander, updateEntries } from './overwriteValues'
import { enrichmentFixture, fixtureDocument } from '../../../__tests__/testUtils/enrichmentFixtures'
it('expands operation templates', () => {
  const { op } = enrichmentFixture()
  const expand = createValueExpander(op, fixtureDocument)
  expect(expand('<operationId>')).toBe('updateUser')
  expect(expand(42)).toBe(42)
})

it('preserves disabled form entries when requested', () => {
  const entries = [{ name: 'optional', value: 'old', disabled: true }]
  updateEntries(
    value => value,
    entries,
    [{ key: 'optional', value: 'new', disable: false }],
    undefined,
    true
  )
  expect(entries).toEqual([{ name: 'optional', value: 'new', disabled: true }])
})
