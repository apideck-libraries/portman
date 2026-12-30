import type { ContractTestConfig } from '../../../../types'
import type { PortmanOperation } from '../../model'
import { addContractCheck } from './addContractCheck'

export function checkResponseContentType(
  op: PortmanOperation,
  setting: ContractTestConfig,
  contentType: string
): void {
  addContractCheck(op, setting.contentType, {
    type: 'header',
    name: 'Content-Type is ' + contentType,
    header: 'Content-Type',
    check: { contains: contentType }
  })
}
