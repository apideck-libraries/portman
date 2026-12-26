import type { PortmanConfig } from '../../../types'
import { clone, requestAt } from '../model'
import type { PortmanCollection, PortmanOperation } from '../model'
import { advancedSecurity } from '../security'

export function applyCollectionSecurity(
  result: PortmanCollection,
  operations: PortmanOperation[],
  globals: PortmanConfig['globals']
): void {
  const security = globals?.securityOverwrites
  if (security) {
    result.collection.request ||= {}
    const advanced = advancedSecurity(security, result.collection.request.auth)
    if (security.remove) {
      delete result.metadata.runtimeAuth
      delete result.collection.request.auth
      for (const op of operations) delete requestAt(result.collection, op.itemPath).http!.auth
    } else if (security.bearer) {
      delete result.metadata.runtimeAuth
      result.collection.request.auth = { type: 'bearer', ...security.bearer }
    } else if (security.basic) {
      delete result.metadata.runtimeAuth
      result.collection.request.auth = { type: 'basic', ...security.basic }
    } else if (security.apiKey || security.apikey) {
      delete result.metadata.runtimeAuth
      const key = (security.apiKey || security.apikey)!
      result.collection.request.auth = {
        type: 'apikey',
        key: key.key,
        value: key.value,
        placement: key.in === 'query' ? 'query' : 'header'
      }
    } else if (advanced) {
      result.metadata.runtimeAuth = advanced.runtimeAuth
      if (advanced.auth) result.collection.request.auth = advanced.auth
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
