import { enrichmentFixture } from '../../__tests__/testUtils/enrichmentFixtures'
import { executePortmanCollection } from './nativeRunner'
import type { HttpDetails } from '../core/openCollectionTypes'

it.each([
  [{ type: 'bearer', token: '{{token}}' }, 'Authorization', 'Bearer secret'],
  [
    { type: 'basic', username: 'alice', password: '{{token}}' },
    'Authorization',
    'Basic ' + Buffer.from('alice:secret').toString('base64')
  ],
  [{ type: 'apikey', key: 'X-Key', value: '{{token}}', placement: 'header' }, 'X-Key', 'secret']
] as const)('executes supported native authentication %j', async (auth, header, value) => {
  const { collection, http } = enrichmentFixture()
  http.url = 'https://example.com/users/:id'
  http.auth = auth as HttpDetails['auth']
  const fetcher = jest.fn(
    async (_url: URL | RequestInfo, _init?: RequestInit) => new Response('{}')
  )
  const report = await executePortmanCollection(collection, {
    fetch: fetcher as typeof fetch,
    variables: { token: 'secret' }
  })
  expect(report.summary.failed).toBe(0)
  expect(new Headers(fetcher.mock.calls[0][1]?.headers).get(header)).toBe(value)
})

it('places query API keys in the URL', async () => {
  const { collection, http } = enrichmentFixture()
  http.url = 'https://example.com/users/:id'
  http.auth = { type: 'apikey', key: 'api_key', value: '{{token}}', placement: 'query' }
  const fetcher = jest.fn(
    async (_url: URL | RequestInfo, _init?: RequestInit) => new Response('{}')
  )
  const report = await executePortmanCollection(collection, {
    fetch: fetcher as typeof fetch,
    variables: { token: 'secret' }
  })
  expect(report.summary.failed).toBe(0)
  expect(new URL(String(fetcher.mock.calls[0][0])).searchParams.get('api_key')).toBe('secret')
})

it('does not send inherited credentials for public requests', async () => {
  const { collection, op, http } = enrichmentFixture()
  http.url = 'https://example.com/users/:id'
  collection.collection.request = { auth: { type: 'bearer', token: 'secret' } }
  op.disableAuth = true
  const fetcher = jest.fn(
    async (_url: URL | RequestInfo, _init?: RequestInit) => new Response('{}')
  )
  const report = await executePortmanCollection(collection, { fetch: fetcher as typeof fetch })
  expect(report.summary.failed).toBe(0)
  expect(new Headers(fetcher.mock.calls[0][1]?.headers).has('Authorization')).toBe(false)
})

it('reports unsupported native authentication without sending a request', async () => {
  const { collection, http } = enrichmentFixture()
  http.url = 'https://example.com/users/:id'
  http.auth = { type: 'digest', username: 'alice', password: 'secret' }
  const fetcher = jest.fn(async () => new Response('{}'))
  const report = await executePortmanCollection(collection, { fetch: fetcher as typeof fetch })
  expect(report.requests[0].error).toBe('Unsupported native authentication: digest')
  expect(fetcher).not.toHaveBeenCalled()
})

it('uses request authentication before collection authentication', async () => {
  const { collection, http } = enrichmentFixture()
  http.url = 'https://example.com/users/:id'
  collection.collection.request = { auth: { type: 'bearer', token: 'global' } }
  http.auth = { type: 'bearer', token: 'local' }
  const fetcher = jest.fn(
    async (_url: URL | RequestInfo, _init?: RequestInit) => new Response('{}')
  )
  await executePortmanCollection(collection, { fetch: fetcher as typeof fetch })
  expect(new Headers(fetcher.mock.calls[0][1]?.headers).get('Authorization')).toBe('Bearer local')
})
