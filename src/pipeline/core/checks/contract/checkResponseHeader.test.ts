import { checkResponseHeader } from './checkResponseHeader'
import { enrichmentFixture } from '../../../../__tests__/testUtils/enrichmentFixtures'

it('creates the enabled checkResponseHeader assertion', () => {
  const { op } = enrichmentFixture()
  checkResponseHeader(
    op,
    { headersPresent: { enabled: true } },
    { headers: { 'X-Id': { required: true }, Optional: {} } }
  )
  expect(op.assertions).toEqual([
    {
      type: 'header',
      name: 'Response header X-Id is present',
      header: 'X-Id',
      check: { exists: true }
    }
  ])
  expect(op.hasContractTests).toBe(true)
})
