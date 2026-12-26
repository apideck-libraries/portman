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

it.each([
  [
    { basic: { username: 'alice', password: 'secret' } },
    { type: 'basic', username: 'alice', password: 'secret' }
  ],
  [
    { apiKey: { key: 'X-Key', value: 'secret', in: 'header' } },
    { type: 'apikey', key: 'X-Key', value: 'secret', placement: 'header' }
  ],
  [
    { apikey: { key: 'key', value: 'secret', in: 'query' } },
    { type: 'apikey', key: 'key', value: 'secret', placement: 'query' }
  ],
  [{ digest: [{ key: 'username', value: 'alice' }] }, { type: 'digest', username: 'alice' }]
])('sets request authentication %j', (setting, expected) => {
  const { collection, op, http } = enrichmentFixture()
  op.disableAuth = true
  overwriteRequestSecurity(collection, op, http, setting)
  expect(http.auth).toEqual(expected)
  expect(op.disableAuth).toBe(false)
})

it('clears stale runtime authentication when changing or removing a scheme', () => {
  const { collection, op, http } = enrichmentFixture()
  overwriteRequestSecurity(collection, op, http, { hawk: [{ key: 'id', value: 'id' }] })
  expect(op.runtimeAuth).toMatchObject({ type: 'hawk' })
  overwriteRequestSecurity(collection, op, http, { bearer: { token: 'token' } })
  expect(op.runtimeAuth).toBeUndefined()
  overwriteRequestSecurity(collection, op, http, { remove: true })
  expect(http.auth).toBeUndefined()
  expect(op.disableAuth).toBe(true)
})

it('reports unsupported request security settings', () => {
  const { collection, op, http } = enrichmentFixture()
  overwriteRequestSecurity(collection, op, http, {})
  expect(collection.metadata.issues).toContainEqual(
    expect.objectContaining({
      severity: 'error',
      capability: 'security-overwrite',
      requestId: op.requestId
    })
  )
})
