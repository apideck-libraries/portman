import type { PortmanAssertion, PortmanOperation } from '../../model'

export function addContractCheck(
  op: PortmanOperation,
  option: { enabled: boolean; excludeForOperations?: string[] } | undefined,
  assertion: PortmanAssertion
): void {
  if (!option?.enabled) return
  const source = op.source
  const ref = source && source.method + '::' + source.path
  if (option.excludeForOperations?.some(x => x === ref || x === source?.operationId)) return
  op.assertions.push(assertion)
  op.hasContractTests = true
}
