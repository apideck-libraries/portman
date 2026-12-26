import { enrichmentFixture } from '../../__tests__/testUtils/enrichmentFixtures'
import { overwriteRequestBody } from '../core/overwrites/overwriteRequestBody'
import { overwriteRequestBaseUrl } from '../core/overwrites/overwriteRequestBaseUrl'
import { replacePathParameter } from '../utils/pathParameters'
import { fuzzCases } from '../core/fuzz'
import { Portman } from '../../Portman'

it('updates existing JSON fields with insert false and leaves absent fields out', () => {
  const { collection, op, http } = enrichmentFixture()
  overwriteRequestBody(
    collection,
    op,
    http,
    [
      { key: 'name', value: 'Bob', insert: false },
      { key: 'newField', value: 1, insert: false }
    ],
    value => value
  )
  expect(JSON.parse((http.body as any).data)).toEqual({ name: 'Bob', id: 42 })
})

it('replaces the root explicitly and merges it by default', () => {
  const { collection, op, http } = enrichmentFixture()
  overwriteRequestBody(
    collection,
    op,
    http,
    [
      { key: '.', value: { name: 'Bob' } },
      { key: '.', value: { only: true }, overwrite: true }
    ],
    value => value
  )
  expect(JSON.parse((http.body as any).data)).toEqual({ only: true })
})

it('honors base URL append and removal', () => {
  const { http } = enrichmentFixture()
  overwriteRequestBaseUrl(http, { value: '/v2', overwrite: false })
  expect(http.url).toBe('{{baseUrl}}/v2/users/:id')
  overwriteRequestBaseUrl(http, { remove: true })
  expect(http.url).toBe('/v2/users/:id')
})

it('preserves suffixes and other parameter names when replacing path parameters', () => {
  expect(replacePathParameter('/j/:id:cancel/:identifier/{id}', 'id', 'a%2Fb')).toBe(
    '/j/a%2Fb:cancel/:identifier/a%2Fb'
  )
})

it('uses operation parameter definitions over path definitions for fuzzing', () => {
  const cases = fuzzCases(
    {
      name: 'Fuzz',
      tests: {},
      fuzzing: [{ requestQueryParams: [{ minimumNumberFields: { enabled: true } }] }]
    },
    { parameters: [{ in: 'query', name: 'limit', schema: { minimum: 10 } }] },
    { parameters: [{ in: 'query', name: 'limit', schema: { minimum: 2 } }] }
  )
  expect(cases).toHaveLength(1)
  expect(cases[0].overwrite.overwriteRequestQueryParams).toEqual([
    expect.objectContaining({ key: 'limit', value: 9 })
  ])
})

it('rejects empty base URL overrides', () => {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Test', version: '1' },
    paths: {}
  })
  expect(() => portman.convert({}, '')).toThrow('base URL override cannot be empty')
  expect(() => portman.convert({}, '  ')).toThrow('base URL override cannot be empty')
})
