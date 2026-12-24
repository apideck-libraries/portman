import { checkResponseStatusCode } from './checkResponseStatusCode'
import { enrichmentFixture } from '../../../../__tests__/testUtils/enrichmentFixtures'

it('creates the enabled checkResponseStatusCode assertion', () => {
  const { op } = enrichmentFixture()
  checkResponseStatusCode(op, { statusCode: { enabled: true } }, 201)
  expect(op.assertions).toEqual([
    { type: 'status', name: 'Response status code is 201', code: 201 }
  ])
  expect(op.hasContractTests).toBe(true)
})
