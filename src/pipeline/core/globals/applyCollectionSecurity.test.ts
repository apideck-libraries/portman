import { applyCollectionSecurity } from './applyCollectionSecurity'
import { enrichmentFixture } from '../../../__tests__/testUtils/enrichmentFixtures'
it('keeps public requests isolated from collection authentication', () => {
  const { collection, op, http } = enrichmentFixture()
  op.disableAuth = true
  applyCollectionSecurity(collection, [op], { securityOverwrites: { bearer: { token: 'secret' } } })
  expect(http.auth).toBeUndefined()
  expect(collection.collection.request?.auth).toBeUndefined()
})

it('applies collection bearer authentication', () => {
  const { collection, op } = enrichmentFixture()
  applyCollectionSecurity(collection, [op], { securityOverwrites: { bearer: { token: 'secret' } } })
  expect(collection.collection.request?.auth).toEqual({ type: 'bearer', token: 'secret' })
})
