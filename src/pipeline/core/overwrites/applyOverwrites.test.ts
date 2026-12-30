import { applyOverwrites } from './applyOverwrites'
import { enrichmentFixture, fixtureDocument } from '../../../__tests__/testUtils/enrichmentFixtures'
it('coordinates request updates with operation templates', () => {
  const { collection, op, http } = enrichmentFixture()
  applyOverwrites(
    collection,
    op,
    {
      overwriteRequestBaseUrl: { value: 'https://other.example' },
      overwriteRequestHeaders: [{ key: 'X-Operation', value: '<operationId>' }],
      overwriteRequestSecurity: { bearer: { token: 'secret' } }
    },
    fixtureDocument
  )
  expect(http.url).toBe('https://other.example/users/:id')
  expect(http.headers).toContainEqual({ name: 'X-Operation', value: 'updateUser' })
  expect(http.auth).toEqual({ type: 'bearer', token: 'secret' })
})
