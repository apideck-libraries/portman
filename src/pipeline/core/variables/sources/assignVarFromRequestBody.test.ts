import { assignVarFromRequestBody } from './assignVarFromRequestBody'
import { enrichmentFixture } from '../../../../__tests__/testUtils/enrichmentFixtures'

it('records the request.body assignment', () => {
  const { op } = enrichmentFixture()
  assignVarFromRequestBody(op, { name: 'saved', ...{ requestBodyProp: 'name' } }, 1)
  expect(op.variableAssignments).toEqual([
    expect.objectContaining({ name: 'saved', source: 'request.body' })
  ])
})
