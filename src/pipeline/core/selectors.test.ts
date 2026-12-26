import { matches } from './selectors'
import { enrichmentFixture } from '../../__tests__/testUtils/enrichmentFixtures'
it('matches operation paths, IDs and explicit exclusions', () => {
  const { op } = enrichmentFixture()
  expect(matches(op, { openApiOperation: 'POST::/users/*' })).toBe(true)
  expect(matches(op, { openApiOperationId: 'updateUser' })).toBe(true)
  expect(
    matches(op, { openApiOperationId: 'updateUser', excludeForOperations: ['updateUser'] })
  ).toBe(false)
})

it('matches direct request identities without an OpenAPI source', () => {
  const { op } = enrichmentFixture()
  delete op.source
  expect(matches(op, { requestIds: ['req_1'] })).toBe(true)
  expect(matches(op, { openApiOperationId: 'updateUser' })).toBe(false)
})
