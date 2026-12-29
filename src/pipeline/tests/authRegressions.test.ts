import { enrichmentFixture } from '../../__tests__/testUtils/enrichmentFixtures'
import { normalizeSecurity } from '../core/security'
import { applyOverwrites } from '../core/overwrites/applyOverwrites'
import { applyCollectionSecurity } from '../core/globals/applyCollectionSecurity'
import { BrunoPlugin } from '../generators/bruno'
import type { BrunoArtifact } from '../generators/bruno'

it('preserves API key name and placement for value-only overwrites', () => {
  const { collection, op, http } = enrichmentFixture()
  collection.collection.request = {
    auth: { type: 'apikey', key: 'api_key', value: 'old', placement: 'query' }
  }
  applyOverwrites(collection, op, { overwriteRequestSecurity: { apiKey: { value: 'new' } } })
  expect(http.auth).toEqual({ type: 'apikey', key: 'api_key', value: 'new', placement: 'query' })
  applyCollectionSecurity(collection, [op], { securityOverwrites: { apiKey: { value: 'global' } } })
  expect(collection.collection.request.auth).toEqual({
    type: 'apikey',
    key: 'api_key',
    value: 'global',
    placement: 'query'
  })
  expect(
    normalizeSecurity({ apiKey: { key: 'other', value: 'v', in: 'header' } }, http.auth)
  ).toEqual({
    kind: 'set',
    auth: { type: 'apikey', key: 'other', value: 'v', placement: 'header' }
  })
})

it('disables inherited auth when an Authorization header is overwritten', () => {
  const { collection, op, http } = enrichmentFixture()
  collection.collection.request = { auth: { type: 'bearer', token: 'valid' } }
  applyOverwrites(collection, op, {
    overwriteRequestHeaders: [{ key: 'Authorization', value: 'Bearer invalid' }]
  })
  expect(op.disableAuth).toBe(true)
  expect(http.auth).toBeUndefined()
  expect(http.headers).toContainEqual({ name: 'Authorization', value: 'Bearer invalid' })
  expect(collection.collection.request.auth).toEqual({ type: 'bearer', token: 'valid' })
})

it('writes collection and folder defaults to Bruno directory files', () => {
  const { collection, op } = enrichmentFixture()
  delete (collection.collection.info as any).type
  collection.collection.request = {
    auth: { type: 'bearer', token: 'root-token' },
    headers: [{ name: 'X-Root', value: 'root-header' }],
    variables: [{ name: 'foo', value: 'bar' }]
  }
  const items = collection.collection.items as any[]
  collection.collection.items = [
    {
      info: { name: 'Tenant', type: 'folder' },
      request: { headers: [{ name: 'X-Tenant', value: 'tenant-header' }] },
      items
    }
  ] as any
  op.itemPath = [0, 0]
  const files = (new BrunoPlugin().export(collection, { format: 'bruno' }).data as BrunoArtifact)
    .files
  expect(files['collection.bru']).toContain('root-token')
  expect(files['collection.bru']).toContain('X-Root')
  expect(files['collection.bru']).toContain('foo: bar')
  expect(files['Tenant/folder.bru']).toContain('X-Tenant')
})
