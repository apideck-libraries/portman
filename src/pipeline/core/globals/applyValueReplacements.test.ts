import { applyValueReplacements } from './applyValueReplacements'
import { enrichmentFixture } from '../../../__tests__/testUtils/enrichmentFixtures'
it('replaces user values while preserving request control fields', () => {
  const { collection, op, http } = enrichmentFixture()
  http.auth = { type: 'bearer', token: '{{bearerToken}}' }
  applyValueReplacements(collection, [op], {
    keyValueReplacements: { bearerToken: '{{myToken}}', 'X-Test': 'new' },
    valueReplacements: { Alice: 'Bob' }
  })
  expect(http.auth).toEqual({ type: 'bearer', token: '{{myToken}}' })
  expect(http.headers?.[0].value).toBe('new')
  expect(JSON.parse((http.body as any).data).name).toBe('Bob')
})

it('applies value replacements in order', () => {
  const { collection, op, http } = enrichmentFixture()
  applyValueReplacements(collection, [op], {
    valueReplacements: { old: 'middle', middle: 'final' }
  })
  expect(http.headers?.[0].value).toBe('final')
})
