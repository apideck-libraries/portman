import { overwriteRequestPathVariables } from './overwriteRequestPathVariables'
import { enrichmentFixture } from '../../../__tests__/testUtils/enrichmentFixtures'
it('updates path values and inserts a missing segment before the query', () => {
  const { http } = enrichmentFixture()
  http.url += '?limit=1'
  const params = http.params!
  overwriteRequestPathVariables(
    http,
    params,
    [
      { key: 'id', value: '99' },
      { key: 'team', value: 'a' }
    ],
    value => value
  )
  expect(http.url).toBe('{{baseUrl}}/users/:id/:team?limit=1')
  expect(params).toEqual(
    expect.arrayContaining([
      { type: 'path', name: 'id', value: '99' },
      { type: 'path', name: 'team', value: 'a' }
    ])
  )
})

it('removes a path segment and its variable', () => {
  const { http } = enrichmentFixture()
  overwriteRequestPathVariables(http, http.params!, [{ key: 'id', remove: true }], value => value)
  expect(http.url).toBe('{{baseUrl}}/users')
  expect(http.params?.some(param => param.type === 'path' && param.name === 'id')).toBe(false)
})
