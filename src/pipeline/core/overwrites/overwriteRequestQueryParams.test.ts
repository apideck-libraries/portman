import { overwriteRequestQueryParams } from './overwriteRequestQueryParams'
import { enrichmentFixture } from '../../../__tests__/testUtils/enrichmentFixtures'
it('updates query parameters without changing path variables', () => {
  const { http } = enrichmentFixture()
  const params = overwriteRequestQueryParams(
    http,
    [
      { key: 'limit', value: '5' },
      { key: 'page', value: '2' }
    ],
    value => value
  )
  expect(params).toEqual([
    { type: 'path', name: 'id', value: '42' },
    { type: 'query', name: 'limit', value: '5' },
    { type: 'query', name: 'page', value: '2' }
  ])
})
