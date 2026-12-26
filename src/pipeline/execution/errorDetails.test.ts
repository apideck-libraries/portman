import { describeExecutionFailure, describeNetworkFailure } from './errorDetails'
import { Portman } from '../../Portman'
import { executePortmanCollection } from './nativeRunner'

it.each([
  ['ENOTFOUND', 'DNS lookup failed'],
  ['ECONNREFUSED', 'Connection refused'],
  ['ECONNRESET', 'Connection reset']
])('reports wrapped network code %s without exposing credentials', async (code, message) => {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Errors', version: '1' },
    servers: [{ url: 'https://example.com' }],
    paths: {
      '/ping': { get: { operationId: 'ping', responses: { '200': { description: 'OK' } } } }
    }
  })
  portman.convert()
  const fetcher = jest.fn().mockRejectedValue({
    message: 'secret password',
    cause: { code, message: 'secret password' }
  })
  const report = await executePortmanCollection(portman.enrich({}), { fetch: fetcher })
  expect(report.requests[0].error).toBe('HTTP request failed: ' + message + ' (' + code + ')')
  expect(JSON.stringify(report)).not.toContain('secret password')
})

it('handles unknown and circular causes safely', () => {
  const error: { cause?: unknown } = {}
  error.cause = error
  expect(describeNetworkFailure(error)).toBe('HTTP request failed')
  expect(describeExecutionFailure(error)).toBe('Native request execution failed')
})
