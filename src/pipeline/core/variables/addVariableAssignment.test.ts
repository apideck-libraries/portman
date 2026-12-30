import { addVariableAssignment } from './addVariableAssignment'
import { enrichmentFixture } from '../../../__tests__/testUtils/enrichmentFixtures'

it('expands operation templates in assignment names', () => {
  const { op } = enrichmentFixture()
  addVariableAssignment(op, { name: '<operationId>_id' }, 'response.body', 'id', 0)
  expect(op.variableAssignments[0]).toMatchObject({
    name: 'updateUser_id',
    source: 'response.body',
    path: 'id'
  })
})
