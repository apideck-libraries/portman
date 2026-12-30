import type { ContractTestConfig } from '../../../../types'
import type { PortmanOperation } from '../../model'
import { addContractCheck } from './addContractCheck'

export function checkResponseJsonBody(op: PortmanOperation, setting: ContractTestConfig): void {
  addContractCheck(op, setting.jsonBody, { type: 'json', name: 'Response has JSON Body' })
}
