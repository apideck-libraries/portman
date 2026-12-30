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

it('reports a value-only API key overwrite when no API key scheme exists', () => {
  const { collection, op, http } = enrichmentFixture()
  http.auth = { type: 'bearer', token: 'original' }
  applyCollectionSecurity(collection, [op], { securityOverwrites: { apiKey: { value: 'new' } } })
  expect(http.auth).toEqual({ type: 'bearer', token: 'original' })
  expect(collection.metadata.issues).toContainEqual(
    expect.objectContaining({
      severity: 'error',
      capability: 'security-overwrite',
      message: 'A value-only API key overwrite requires at least one API key scheme'
    })
  )
})

it('reports an API key scheme without a name', () => {
  const { collection, op, http } = enrichmentFixture()
  http.auth = { type: 'apikey', value: 'old', placement: 'header' }
  applyCollectionSecurity(collection, [op], { securityOverwrites: { apiKey: { value: 'new' } } })
  expect(collection.metadata.issues).toContainEqual(
    expect.objectContaining({
      severity: 'error',
      capability: 'security-overwrite',
      requestId: op.requestId
    })
  )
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
])('sets collection authentication %j', (securityOverwrites, expected) => {
  const { collection, op, http } = enrichmentFixture()
  op.inheritedAuth = true
  applyCollectionSecurity(collection, [op], { securityOverwrites })
  expect(collection.collection.request?.auth).toEqual(expected)
  expect(http.auth).toEqual(expected)
})

it('removes collection and request credentials and clears runtime authentication', () => {
  const { collection, op, http } = enrichmentFixture()
  collection.collection.request = { auth: { type: 'bearer', token: 'secret' } }
  collection.metadata.runtimeAuth = { runtime: 'postman', type: 'hawk', parameters: {} }
  http.auth = { type: 'bearer', token: 'secret' }
  applyCollectionSecurity(collection, [op], { securityOverwrites: { remove: true } })
  expect(collection.collection.request.auth).toBeUndefined()
  expect(collection.metadata.runtimeAuth).toBeUndefined()
  expect(http.auth).toBeUndefined()
})

it('keeps runtime-only authentication explicit', () => {
  const { collection, op } = enrichmentFixture()
  applyCollectionSecurity(collection, [op], {
    securityOverwrites: { hawk: [{ key: 'id', value: 'id' }] }
  })
  expect(collection.metadata.runtimeAuth).toEqual({
    runtime: 'postman',
    type: 'hawk',
    parameters: { id: 'id' }
  })
})

it('copies inherited credentials to private requests when public requests exist', () => {
  const { collection, op, http } = enrichmentFixture()
  const publicOp = { ...op, requestId: 'public', itemPath: [1], disableAuth: true }
  const publicItem = JSON.parse(JSON.stringify(collection.collection.items![0]))
  collection.collection.items!.push(publicItem)
  applyCollectionSecurity(collection, [op, publicOp], {
    securityOverwrites: { bearer: { token: 'secret' } }
  })
  expect(http.auth).toEqual({ type: 'bearer', token: 'secret' })
  expect(publicItem.http.auth).toBeUndefined()
  expect(collection.collection.request?.auth).toBeUndefined()
})

it('reports unsupported global security settings', () => {
  const { collection, op } = enrichmentFixture()
  applyCollectionSecurity(collection, [op], { securityOverwrites: { invalid: true } as any })
  expect(collection.metadata.issues).toContainEqual(
    expect.objectContaining({
      severity: 'error',
      capability: 'security-overwrite'
    })
  )
})
