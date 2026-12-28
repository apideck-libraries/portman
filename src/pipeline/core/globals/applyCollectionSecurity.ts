import type { PortmanConfig } from '../../../types'
import { clone, requestAt } from '../model'
import type { PortmanCollection, PortmanOperation } from '../model'
import { normalizeSecurity } from '../security'

export function applyCollectionSecurity(
  result: PortmanCollection,
  operations: PortmanOperation[],
  globals: PortmanConfig['globals']
): void {
  const security = globals?.securityOverwrites
  if (security) {
    result.collection.request ||= {}
    const normalized = normalizeSecurity(security, result.collection.request.auth)
    if (normalized?.kind === 'remove') {
      delete result.metadata.runtimeAuth
      delete result.collection.request.auth
      for (const op of operations) delete requestAt(result.collection, op.itemPath).http!.auth
    } else if (normalized?.kind === 'set') {
      if (normalized.runtimeAuth) result.metadata.runtimeAuth = normalized.runtimeAuth
      else delete result.metadata.runtimeAuth
      if (normalized.auth) result.collection.request.auth = normalized.auth
      else delete result.collection.request.auth
    } else if (Object.keys(security).length) {
      ;(result.metadata.issues ||= []).push({
        severity: 'error',
        capability: 'security-overwrite',
        message: 'Unsupported global security overwrite'
      })
    }
  }
  // Keep explicitly public requests isolated from collection-level credentials.
  const inheritedAuth = result.collection.request?.auth
  if (security && inheritedAuth) {
    for (const op of operations) {
      if (op.inheritedAuth && !op.disableAuth)
        requestAt(result.collection, op.itemPath).http!.auth = clone(inheritedAuth)
    }
  }
  if (inheritedAuth && operations.some(op => op.disableAuth)) {
    for (const op of operations) {
      const http = requestAt(result.collection, op.itemPath).http!
      if (!op.disableAuth && (!http.auth || http.auth === 'inherit'))
        http.auth = clone(inheritedAuth)
    }
    delete result.collection.request!.auth
  }
}
