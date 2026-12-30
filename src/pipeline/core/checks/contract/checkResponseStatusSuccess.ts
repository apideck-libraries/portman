import type { ContractTestConfig } from '../../../../types'
import type { PortmanOperation } from '../../model'
import { addContractCheck } from './addContractCheck'

export function checkResponseStatusSuccess(
  op: PortmanOperation,
  setting: ContractTestConfig
): void {
  addContractCheck(op, setting.statusSuccess, {
    type: 'status',
    name: 'Status code is 2xx',
    code: '2xx'
  })
}
