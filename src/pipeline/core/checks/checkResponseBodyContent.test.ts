import { checkResponseBodyContent } from './checkResponseBodyContent'
import { enrichmentFixture } from '../../../__tests__/testUtils/enrichmentFixtures'

it('creates a body content check', () => {
  const { op } = enrichmentFixture()
  checkResponseBodyContent(op, { key: 'id', value: 42 })
  expect(op.assertions).toContainEqual(
    expect.objectContaining({ type: 'body', path: 'id', check: { equals: 42 } })
  )
})
