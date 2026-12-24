import type { PortmanCollection, PortmanOperation } from './model'
import { matches } from './selectors'
import type { Selector } from './selectors'

export function selectOperations(
  result: PortmanCollection,
  operations: PortmanOperation[],
  selector: Selector
): PortmanOperation[] {
  const selected = operations.filter(op => matches(op, selector))
  const target =
    selector.requestId ||
    selector.requestIds?.join(', ') ||
    selector.openApiOperation ||
    selector.openApiOperationId ||
    selector.openApiOperationIds?.join(', ')
  // Exclusions can intentionally remove all matches.
  if (
    target &&
    !operations.some(op => matches(op, { ...selector, excludeForOperations: undefined }))
  ) {
    const message = 'No matching request for target: ' + target
    const issues = (result.metadata.issues ||= [])
    if (!issues.some(issue => issue.capability === 'missing-target' && issue.message === message))
      issues.push({ severity: 'warning', capability: 'missing-target', message })
  }
  return selected
}
