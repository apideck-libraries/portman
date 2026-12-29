import type { ContractTestConfig } from '../../../../types'
import type { PortmanOperation } from '../../model'
import { addContractCheck } from './addContractCheck'

export function checkResponseStatusCode(
  op: PortmanOperation,
  setting: ContractTestConfig,
  responseCode: number | '2xx'
): void {
  const code = setting.statusCode?.code ?? responseCode
  // A default response has no numeric status code to assert.
  if (code === '2xx' || Number.isFinite(code))
    addContractCheck(op, setting.statusCode, {
      type: 'status',
      name: 'Response status code is ' + code,
      code
    })
}
