import { applyCollectionVariables } from './applyCollectionVariables'
import { enrichmentFixture } from '../../../__tests__/testUtils/enrichmentFixtures'
it('sets typed collection variables and runtime scripts', () => {
  const { collection } = enrichmentFixture()
  applyCollectionVariables(collection, {
    collectionVariables: { count: 3, token: 'abc' },
    collectionTestScripts: ['test()']
  })
  expect(collection.collection.request?.variables).toEqual([
    { name: 'count', value: { type: 'number', data: '3' } },
    { name: 'token', value: 'abc' }
  ])
  expect(collection.metadata.globalScripts).toEqual([
    { runtime: 'postman', phase: 'tests', code: 'test()' }
  ])
})
