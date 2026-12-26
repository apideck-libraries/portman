import { overwriteRequestBaseUrl } from './overwriteRequestBaseUrl'
import { enrichmentFixture } from '../../../__tests__/testUtils/enrichmentFixtures'
it('replaces the base URL while preserving the path', () => {
  const { http } = enrichmentFixture()
  overwriteRequestBaseUrl(http, { value: 'https://files.example.com' })
  expect(http.url).toBe('https://files.example.com/users/:id')
})

it('leaves the URL alone when overwriting is disabled', () => {
  const { http } = enrichmentFixture()
  overwriteRequestBaseUrl(http, { value: 'https://other.example', overwrite: false })
  expect(http.url).toBe('{{baseUrl}}/users/:id')
})
