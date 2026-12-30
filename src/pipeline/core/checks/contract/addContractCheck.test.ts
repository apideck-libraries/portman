import { addContractCheck } from './addContractCheck'
import { enrichmentFixture } from '../../../../__tests__/testUtils/enrichmentFixtures'

it('respects disabled and excluded checks', () => {
  const { op } = enrichmentFixture()
  const assertion = { type: 'status' as const, name: 'Success', code: '2xx' as const }
  addContractCheck(op, { enabled: false }, assertion)
  addContractCheck(op, { enabled: true, excludeForOperations: ['updateUser'] }, assertion)
  expect(op.assertions).toEqual([])
  addContractCheck(op, { enabled: true }, assertion)
  expect(op.assertions).toEqual([assertion])
})
