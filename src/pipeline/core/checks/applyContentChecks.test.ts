import type { PortmanOperation } from '../model'
import { applyContentChecks } from './applyContentChecks'

it('preserves body checks before header checks across settings', () => {
  const op: PortmanOperation = {
    requestId: 'request',
    itemPath: [],
    assertions: [],
    variableAssignments: [],
    scripts: []
  }
  applyContentChecks(op, [
    { responseBodyTests: [{ key: 'id' }], responseHeaderTests: [{ key: 'X-Id' }] },
    { responseBodyTests: [{ key: 'name' }] }
  ])
  expect(op.assertions.map(assertion => assertion.type)).toEqual(['body', 'body', 'header'])
})
