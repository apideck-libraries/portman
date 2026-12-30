import { checkResponseStatusSuccess } from './checkResponseStatusSuccess'
import { enrichmentFixture } from '../../../../__tests__/testUtils/enrichmentFixtures'

it('creates the enabled checkResponseStatusSuccess assertion', () => {
  const { op } = enrichmentFixture()
  checkResponseStatusSuccess(op, { statusSuccess: { enabled: true } })
  expect(op.assertions).toEqual([{ type: 'status', name: 'Status code is 2xx', code: '2xx' }])
  expect(op.hasContractTests).toBe(true)
})
