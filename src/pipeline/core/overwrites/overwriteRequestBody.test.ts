import { overwriteRequestBody } from './overwriteRequestBody'
import { enrichmentFixture } from '../../../__tests__/testUtils/enrichmentFixtures'
it('updates JSON and removes fields', () => {
  const { collection, op, http } = enrichmentFixture()
  overwriteRequestBody(
    collection,
    op,
    http,
    [
      { key: 'name', value: 'Bob' },
      { key: 'id', remove: true }
    ],
    value => value
  )
  expect(http.body).toEqual({ type: 'json', data: JSON.stringify({ name: 'Bob' }, null, 2) })
})

it('reports an invalid JSON body without throwing', () => {
  const { collection, op, http } = enrichmentFixture()
  http.body = { type: 'json', data: '{' }
  overwriteRequestBody(collection, op, http, [{ key: 'name', value: 'Bob' }], value => value)
  expect(collection.metadata.issues).toEqual([
    expect.objectContaining({ severity: 'error', requestId: op.requestId })
  ])
})
