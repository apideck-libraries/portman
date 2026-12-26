import { checkResponseBodyEmpty } from './checkResponseBodyEmpty'
import { enrichmentFixture } from '../../../../__tests__/testUtils/enrichmentFixtures'

it('creates the enabled checkResponseBodyEmpty assertion', () => {
  const { op } = enrichmentFixture()
  checkResponseBodyEmpty(op, { jsonBody: { enabled: true } })
  expect(op.assertions).toEqual([{ type: 'empty', name: 'Response has empty Body' }])
  expect(op.hasContractTests).toBe(true)
})
