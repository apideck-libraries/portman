import { assignVarFromValue } from './assignVarFromValue'
import { enrichmentFixture } from '../../../../__tests__/testUtils/enrichmentFixtures'

it('records the value assignment', () => {
  const { op } = enrichmentFixture()
  assignVarFromValue(op, { name: 'saved', ...{ value: 0 } }, 1)
  expect(op.variableAssignments).toEqual([
    expect.objectContaining({ name: 'saved', source: 'value' })
  ])
})
