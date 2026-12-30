import type { PortmanConfig } from '../../../types'
import { clone, requestAt } from '../model'
import type { PortmanCollection, PortmanOperation } from '../model'
import { authForOperation, normalizeSecurity, removeApiKeyEntries } from '../security'

export function applyCollectionSecurity(
  result: PortmanCollection,
  operations: PortmanOperation[],
  globals: PortmanConfig['globals']
): void {
  const security = globals?.securityOverwrites
  const apiKey = security?.apikey || security?.apiKey
  // A partial API key setting belongs to each effective scheme. Resolve it
  // before changing collection authentication or splitting inherited auth.
  const perOperationKey = apiKey && apiKey.key === undefined
  if (perOperationKey) {
    let foundApiKey = false
    for (const op of operations) {
      if (op.disableAuth) continue
      const current = authForOperation(result, op)
      // A value-only API key overwrite applies to API key schemes only.
      // Leave other authentication methods unchanged.
      if (!current || current === 'inherit' || current.type !== 'apikey') continue
      foundApiKey = true
      if (!current.key) {
        ;(result.metadata.issues ||= []).push({
          severity: 'error',
          capability: 'security-overwrite',
          requestId: op.requestId,
          message: 'The API key scheme requires a name for a value-only overwrite'
        })
        continue
      }
      const normalized = normalizeSecurity(security!, current)
      if (normalized?.kind === 'set' && normalized.auth) {
        const http = requestAt(result.collection, op.itemPath).http!
        removeApiKeyEntries(http, current)
        http.auth = normalized.auth
        delete op.inheritedAuth
      }
    }
    if (!foundApiKey) {
      ;(result.metadata.issues ||= []).push({
        severity: 'error',
        capability: 'security-overwrite',
        message: 'A value-only API key overwrite requires at least one API key scheme'
      })
    }
  }
  if (security && !perOperationKey) {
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
  if (security && !perOperationKey && inheritedAuth) {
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
