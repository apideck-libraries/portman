import type { ContractTestConfig } from '../../../../types'
import type { PortmanOperation } from '../../model'
import { addContractCheck } from './addContractCheck'

export function checkResponseTime(op: PortmanOperation, setting: ContractTestConfig): void {
  if (setting.responseTime)
    addContractCheck(op, setting.responseTime, {
      type: 'time',
      name: 'Response time is less than ' + setting.responseTime.maxMs + 'ms',
      maxMs: setting.responseTime.maxMs
    })
}
