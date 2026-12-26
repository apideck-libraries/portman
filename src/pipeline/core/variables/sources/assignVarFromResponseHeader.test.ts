import { assignVarFromResponseHeader } from './assignVarFromResponseHeader'
import { enrichmentFixture } from '../../../../__tests__/testUtils/enrichmentFixtures'

it('records the response.header assignment', () => {
  const { op } = enrichmentFixture()
  assignVarFromResponseHeader(op, { name: 'saved', ...{ responseHeaderProp: 'Location' } }, 1)
  expect(op.variableAssignments).toEqual([
    expect.objectContaining({ name: 'saved', source: 'response.header' })
  ])
})
