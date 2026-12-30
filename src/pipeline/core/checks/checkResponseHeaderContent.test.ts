import { checkResponseHeaderContent } from './checkResponseHeaderContent'
import { enrichmentFixture } from '../../../__tests__/testUtils/enrichmentFixtures'

it('creates a header content check', () => {
  const { op } = enrichmentFixture()
  checkResponseHeaderContent(op, { key: 'X-Id', contains: 'abc' })
  expect(op.assertions).toContainEqual(
    expect.objectContaining({ type: 'header', header: 'X-Id', check: { contains: 'abc' } })
  )
})
