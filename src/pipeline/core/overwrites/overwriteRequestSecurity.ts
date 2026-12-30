import type { OverwriteRequestConfig } from '../../../types'
import type { HttpDetails } from '../openCollectionTypes'
import type { PortmanCollection, PortmanOperation } from '../model'
import { authForOperation, normalizeSecurity, removeApiKeyEntries } from '../security'

export function overwriteRequestSecurity(
  result: PortmanCollection,
  op: PortmanOperation,
  http: HttpDetails,
  s: OverwriteRequestConfig['overwriteRequestSecurity']
): void {
  if (!s) return
  delete op.inheritedAuth
  const current = authForOperation(result, op)
  const normalized = normalizeSecurity(s, current)
  if (normalized?.kind === 'remove') {
    delete http.auth
    delete op.runtimeAuth
    op.disableAuth = true
  } else if (normalized?.kind === 'set') {
    if (
      normalized.auth &&
      normalized.auth !== 'inherit' &&
      normalized.auth.type === 'apikey' &&
      !normalized.auth.key
    ) {
      ;(result.metadata.issues ||= []).push({
        severity: 'error',
        capability: 'security-overwrite',
        requestId: op.requestId,
        message: 'An API key name is required when the request has no API key scheme'
      })
      return
    }
    if (normalized.auth && normalized.auth !== 'inherit' && normalized.auth.type === 'apikey')
      removeApiKeyEntries(http, current)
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
