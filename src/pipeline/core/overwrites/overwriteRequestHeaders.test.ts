import { overwriteRequestHeaders } from './overwriteRequestHeaders'
import { enrichmentFixture } from '../../../__tests__/testUtils/enrichmentFixtures'
it('updates, appends, inserts and removes headers', () => {
  const { http } = enrichmentFixture()
  overwriteRequestHeaders(
    http,
    [
      { key: 'X-Test', value: '-new', overwrite: false },
      { key: 'X-New', value: 'added' }
    ],
    value => value
  )
  expect(http.headers).toEqual([
    { name: 'X-Test', value: 'old-new' },
    { name: 'X-New', value: 'added' }
  ])
  overwriteRequestHeaders(http, [{ key: 'X-*', remove: true }], value => value)
  expect(http.headers).toEqual([])
})
