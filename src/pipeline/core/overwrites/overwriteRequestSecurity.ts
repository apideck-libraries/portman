import type { OverwriteRequestConfig } from '../../../types'
import type { HttpDetails } from '../openCollectionTypes'
import type { PortmanCollection, PortmanOperation } from '../model'
import { authForOperation, normalizeSecurity } from '../security'

export function overwriteRequestSecurity(
  result: PortmanCollection,
  op: PortmanOperation,
  http: HttpDetails,
  s: OverwriteRequestConfig['overwriteRequestSecurity']
): void {
  if (!s) return
  delete op.inheritedAuth
  const normalized = normalizeSecurity(s, authForOperation(result, op))
  if (normalized?.kind === 'remove') {
    delete http.auth
    delete op.runtimeAuth
    op.disableAuth = true
  } else if (normalized?.kind === 'set') {
    op.disableAuth = false
    if (normalized.runtimeAuth) op.runtimeAuth = normalized.runtimeAuth
    else delete op.runtimeAuth
    if (normalized.auth) http.auth = normalized.auth
    else delete http.auth
  } else
    (result.metadata.issues ||= []).push({
      severity: 'error',
      capability: 'security-overwrite',
      requestId: op.requestId,
      message: 'Unsupported security overwrite'
    })
}
