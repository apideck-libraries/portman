import type { ContractTestConfig } from '../../../../types'
import type { PortmanOperation } from '../../model'
import { addContractCheck } from './addContractCheck'
import type { StatusRange } from '../../statusRanges'

export function checkResponseStatusCode(
  op: PortmanOperation,
  setting: ContractTestConfig,
  responseCode: number | StatusRange
): void {
  const code = setting.statusCode?.code ?? responseCode
  // A default response has no status code or range to assert.
  if (typeof code === 'string' || Number.isFinite(code))
    addContractCheck(op, setting.statusCode, {
      type: 'status',
      name: 'Response status code is ' + code,
      code
    })
}
