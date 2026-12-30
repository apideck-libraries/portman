import { contentAssertions } from './contentChecks'
import { enrichmentFixture } from '../../../__tests__/testUtils/enrichmentFixtures'
it('creates separate body checks for existence and value', () => {
  const { op } = enrichmentFixture()
  contentAssertions(op, { key: 'id', value: 42 }, 'body')
  expect(op.assertions).toEqual([
    expect.objectContaining({ type: 'body', path: 'id', check: { exists: true } }),
    expect.objectContaining({ type: 'body', path: 'id', check: { equals: 42 }, whenPresent: true })
  ])
})

it('creates header checks', () => {
  const { op } = enrichmentFixture()
  contentAssertions(op, { key: 'X-Id', notExist: true }, 'header')
  expect(op.assertions).toEqual([
    expect.objectContaining({ type: 'header', header: 'X-Id', check: { exists: false } })
  ])
})
