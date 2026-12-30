import { checkResponseTime } from './checkResponseTime'
import { enrichmentFixture } from '../../../../__tests__/testUtils/enrichmentFixtures'

it('creates the enabled checkResponseTime assertion', () => {
  const { op } = enrichmentFixture()
  checkResponseTime(op, { responseTime: { enabled: true, maxMs: 100 } })
  expect(op.assertions).toEqual([
    { type: 'time', name: 'Response time is less than 100ms', maxMs: 100 }
  ])
  expect(op.hasContractTests).toBe(true)
})
