import { enrichmentFixture, fixtureDocument } from '../../__tests__/testUtils/enrichmentFixtures'
import { clone, requestAt } from '../core/model'
import { enrichCollection } from '../core/enrich'
import { createVariationBuilder } from '../core/variations/createVariationBuilder'
import { applyValueReplacements } from '../core/globals/applyValueReplacements'
import { BrunoOpenApiConverter } from '../input/openapi'
import { OpenCollectionPlugin } from '../generators/opencollection'

it('applies variable casing to collection auth while preserving explicit request auth', () => {
  const { collection, http } = enrichmentFixture()
  collection.collection.request = { auth: { type: 'bearer', token: '{{bearerToken}}' } }
  http.auth = { type: 'bearer', token: '{{bearerToken}}' }
  const result = enrichCollection(collection, { globals: { variableCasing: 'snakeCase' } })
  expect(requestAt(result.collection, [0]).http?.auth).toEqual({
    type: 'bearer',
    token: '{{bearerToken}}'
  })
  expect(result.collection.request?.auth).toEqual({ type: 'bearer', token: '{{bearer_token}}' })
})

it('preserves runtime authentication and no-auth flags on variations', () => {
  const { collection, op } = enrichmentFixture()
  op.runtimeAuth = { runtime: 'postman', type: 'hawk', parameters: { authId: 'id' } }
  op.disableAuth = true
  const folder: any = { items: [] }
  collection.collection.items!.push(folder)
  createVariationBuilder(collection, {}, fixtureDocument)(
    op,
    { name: 'Variation', tests: {} },
    folder,
    [1],
    {}
  )
  const variation = Object.values(collection.operations).find(candidate => candidate !== op)!
  expect(variation.runtimeAuth).toEqual(op.runtimeAuth)
  expect(variation.runtimeAuth).not.toBe(op.runtimeAuth)
  expect(variation.disableAuth).toBe(true)
})

it('exports a no-auth request without inherited credentials', () => {
  const collection = new BrunoOpenApiConverter().convert(fixtureDocument)
  const op = Object.values(collection.operations)[0]
  collection.collection.request ||= {}
  collection.collection.request.auth = { type: 'bearer', token: '{{token}}' }
  const original = clone(requestAt(collection.collection, op.itemPath))
  const secondIndex = collection.collection.items!.push(original) - 1
  collection.operations.other = {
    ...clone(op),
    requestId: 'other',
    itemPath: [secondIndex],
    disableAuth: true
  }
  const result = new OpenCollectionPlugin().export(collection, { format: 'opencollection' })
    .data as any
  expect(result.request?.auth).toBeUndefined()
  expect(requestAt(result, op.itemPath).http?.auth).toEqual({ type: 'bearer', token: '{{token}}' })
  expect(requestAt(result, [secondIndex]).http?.auth).toBeUndefined()
})

it('keeps numeric variables typed and converts HTTP fields to strings', () => {
  const { collection, op, http } = enrichmentFixture()
  collection.collection.request = { variables: [{ name: 'count', value: '1' }] }
  applyValueReplacements(collection, [op], { keyValueReplacements: { count: 42, 'X-Test': 123 } })
  expect(collection.collection.request.variables?.[0].value).toEqual({ type: 'number', data: '42' })
  expect(http.headers?.[0].value).toBe('123')
})
