import { checkResponseJsonBody } from './checkResponseJsonBody'
import { enrichmentFixture } from '../../../../__tests__/testUtils/enrichmentFixtures'

it('creates the enabled checkResponseJsonBody assertion', () => {
  const { op } = enrichmentFixture()
  checkResponseJsonBody(op, { jsonBody: { enabled: true } })
  expect(op.assertions).toEqual([{ type: 'json', name: 'Response has JSON Body' }])
  expect(op.hasContractTests).toBe(true)
})
