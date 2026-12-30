import { overwriteRequestBaseUrl } from './overwriteRequestBaseUrl'
import { enrichmentFixture } from '../../../__tests__/testUtils/enrichmentFixtures'
it('replaces the base URL while preserving the path', () => {
  const { http } = enrichmentFixture()
  overwriteRequestBaseUrl(http, { value: 'https://files.example.com' })
  expect(http.url).toBe('https://files.example.com/users/:id')
})

it('appends to the base URL when overwriting is disabled', () => {
  const { http } = enrichmentFixture()
  overwriteRequestBaseUrl(http, { value: '/v2', overwrite: false })
  expect(http.url).toBe('{{baseUrl}}/v2/users/:id')
})
