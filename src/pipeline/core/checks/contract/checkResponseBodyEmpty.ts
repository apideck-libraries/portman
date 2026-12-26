import type { ContractTestConfig } from '../../../../types'
import type { PortmanOperation } from '../../model'
import { addContractCheck } from './addContractCheck'

export function checkResponseBodyEmpty(op: PortmanOperation, setting: ContractTestConfig): void {
  addContractCheck(op, setting.jsonBody, { type: 'empty', name: 'Response has empty Body' })
}
