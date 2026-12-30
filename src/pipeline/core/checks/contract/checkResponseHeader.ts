import type { ContractTestConfig } from '../../../../types'
import type { PortmanOperation } from '../../model'
import { addContractCheck } from './addContractCheck'

export function checkResponseHeader(
  op: PortmanOperation,
  setting: ContractTestConfig,
  response: unknown
): void {
  for (const [header, value] of Object.entries((response as any)?.headers || {})) {
    if ((value as any)?.required)
      addContractCheck(op, setting.headersPresent, {
        type: 'header',
        name: 'Response header ' + header + ' is present',
        header,
        check: { exists: true }
      })
  }
}
