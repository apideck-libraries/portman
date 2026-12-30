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

it.each([undefined, true])('replaces the root object with overwrite=%s', overwrite => {
  const { collection, op, http } = enrichmentFixture()
  http.body = { type: 'json', data: JSON.stringify({ id: 1, name: 'Alice' }) }
  overwriteRequestBody(
    collection,
    op,
    http,
    [{ key: '.', value: { name: 'Bob' }, overwrite }],
    v => v
  )
  expect(JSON.parse(http.body.data as string)).toEqual({ name: 'Bob' })
})

it('replaces a root array by default', () => {
  const { collection, op, http } = enrichmentFixture()
  http.body = { type: 'json', data: JSON.stringify([{ id: 1 }]) }
  overwriteRequestBody(collection, op, http, [{ key: '.', value: [{ id: 2 }] }], v => v)
  expect(JSON.parse(http.body.data as string)).toEqual([{ id: 2 }])
})

it('merges root objects when overwrite is false', () => {
  const { collection, op, http } = enrichmentFixture()
  http.body = { type: 'json', data: JSON.stringify({ id: 1, name: 'Alice' }) }
  overwriteRequestBody(
    collection,
    op,
    http,
    [{ key: '.', value: { name: 'Bob' }, overwrite: false }],
    v => v
  )
  expect(JSON.parse(http.body.data as string)).toEqual({ id: 1, name: 'Bob' })
})

it('appends to a root array when overwrite is false', () => {
  const { collection, op, http } = enrichmentFixture()
  http.body = { type: 'json', data: JSON.stringify([{ id: 1 }]) }
  overwriteRequestBody(
    collection,
    op,
    http,
    [{ key: '.', value: [{ id: 2 }], overwrite: false }],
    v => v
  )
  expect(JSON.parse(http.body.data as string)).toEqual([{ id: 1 }, { id: 2 }])
})

it('reports an invalid JSON body without throwing', () => {
  const { collection, op, http } = enrichmentFixture()
  http.body = { type: 'json', data: '{' }
  overwriteRequestBody(collection, op, http, [{ key: 'name', value: 'Bob' }], value => value)
  expect(collection.metadata.issues).toEqual([
    expect.objectContaining({ severity: 'error', requestId: op.requestId })
  ])
})
