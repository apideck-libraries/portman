import { overwriteRequestSecurity } from './overwriteRequestSecurity'
import { enrichmentFixture } from '../../../__tests__/testUtils/enrichmentFixtures'
it('sets bearer authentication and can remove it', () => {
  const { collection, op, http } = enrichmentFixture()
  op.inheritedAuth = true
  overwriteRequestSecurity(collection, op, http, { bearer: { token: '{{bearerToken}}' } })
  expect(http.auth).toEqual({ type: 'bearer', token: '{{bearerToken}}' })
  expect(op.inheritedAuth).toBeUndefined()
  overwriteRequestSecurity(collection, op, http, { remove: true })
  expect(http.auth).toBeUndefined()
  expect(op.disableAuth).toBe(true)
})
