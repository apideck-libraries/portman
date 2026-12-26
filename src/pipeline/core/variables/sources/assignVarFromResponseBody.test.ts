import { assignVarFromResponseBody } from './assignVarFromResponseBody'
import { enrichmentFixture } from '../../../../__tests__/testUtils/enrichmentFixtures'

it('records the response.body assignment', () => {
  const { op } = enrichmentFixture()
  assignVarFromResponseBody(op, { name: 'saved', ...{ responseBodyProp: 'id' } }, 1)
  expect(op.variableAssignments).toEqual([
    expect.objectContaining({ name: 'saved', source: 'response.body' })
  ])
})
