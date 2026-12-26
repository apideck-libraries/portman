import type { ContractTestConfig } from '../../../../types'
import type { PortmanOperation } from '../../model'
import { addContractCheck } from './addContractCheck'

export function checkResponseStatusCode(
  op: PortmanOperation,
  setting: ContractTestConfig,
  responseCode: number
): void {
  const code = setting.statusCode?.code || responseCode
  if (setting.statusCode?.enabled && !Number.isFinite(code)) {
    throw new Error(
      'A numeric status code is required for contract tests: ' +
        op.source?.method +
        ' ' +
        op.source?.path
    )
  }
  if (Number.isFinite(code))
    addContractCheck(op, setting.statusCode, {
      type: 'status',
      name: 'Response status code is ' + code,
      code
    })
}
