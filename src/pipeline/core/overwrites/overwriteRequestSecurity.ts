import type { OverwriteRequestConfig } from '../../../types'
import type { HttpDetails } from '../openCollectionTypes'
import type { PortmanCollection, PortmanOperation } from '../model'
import { advancedSecurity } from '../security'

export function overwriteRequestSecurity(
  result: PortmanCollection,
  op: PortmanOperation,
  http: HttpDetails,
  s: OverwriteRequestConfig['overwriteRequestSecurity']
): void {
  if (!s) return
  delete op.inheritedAuth
  const advanced = advancedSecurity(s, http.auth)
  if (s.remove) {
    delete http.auth
    delete op.runtimeAuth
    op.disableAuth = true
  } else if (s.bearer) {
    delete op.runtimeAuth
    op.disableAuth = false
    http.auth = { type: 'bearer', token: s.bearer.token }
  } else if (s.basic) {
    delete op.runtimeAuth
    op.disableAuth = false
    http.auth = { type: 'basic', ...s.basic }
  } else if (s.apikey || s.apiKey) {
    delete op.runtimeAuth
    const key = (s.apikey || s.apiKey)!
    op.disableAuth = false
    http.auth = {
      type: 'apikey',
      key: key.key,
      value: key.value,
      placement: key.in === 'query' ? 'query' : 'header'
    }
  } else if (advanced) {
    op.disableAuth = false
    op.runtimeAuth = advanced.runtimeAuth
    if (advanced.auth) http.auth = advanced.auth
    else delete http.auth
  } else
    (result.metadata.issues ||= []).push({
      severity: 'error',
      capability: 'security-overwrite',
      requestId: op.requestId,
      message: 'Unsupported security overwrite'
    })
}
