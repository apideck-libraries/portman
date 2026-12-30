import { selectOperations } from './selectOperations'
import { enrichmentFixture } from '../../__tests__/testUtils/enrichmentFixtures'

it('reports missing targets once and does not warn for excluded matches', () => {
  const { collection, op } = enrichmentFixture()
  selectOperations(collection, [op], { openApiOperationId: 'missing' })
  selectOperations(collection, [op], { openApiOperationId: 'missing' })
  expect(
    selectOperations(collection, [op], {
      openApiOperationId: 'updateUser',
      excludeForOperations: ['updateUser']
    })
  ).toEqual([])
  expect(collection.metadata.issues).toEqual([
    expect.objectContaining({
      severity: 'warning',
      capability: 'missing-target',
      message: expect.stringContaining('missing')
    })
  ])
})
