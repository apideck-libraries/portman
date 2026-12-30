import { matchPath } from '../../utils'
import type { PortmanOperation } from './model'

export type Selector = {
  requestId?: string
  requestIds?: string[]
  openApiOperation?: string
  openApiOperationId?: string
  openApiOperationIds?: string[]
  excludeForOperations?: string[]
}

export function matches(op: PortmanOperation, selector: Selector): boolean {
  if (selector.requestId || selector.requestIds) {
    return selector.requestId === op.requestId || !!selector.requestIds?.includes(op.requestId)
  }
  const source = op.source
  if (!source) return false
  const ref = source.method + '::' + source.path
  if (selector.excludeForOperations?.some(x => x === ref || x === source.operationId)) return false
  if (selector.openApiOperation) {
    const [method, path] = selector.openApiOperation.split('::')
    return (
      !!path &&
      (method === '*' ||
        method === source.method ||
        (!source.additional && method.toUpperCase() === source.method)) &&
      matchPath(path, source.path)
    )
  }
  if (selector.openApiOperationId) return selector.openApiOperationId === source.operationId
  return !!source.operationId && !!selector.openApiOperationIds?.includes(source.operationId)
}
