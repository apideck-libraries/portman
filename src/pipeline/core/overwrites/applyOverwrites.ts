import type { OverwriteRequestConfig } from '../../../types'
import { requestAt } from '../model'
import type { OpenApiDocument, PortmanCollection, PortmanOperation } from '../model'
import { createValueExpander } from './overwriteValues'
import { overwriteRequestHeaders } from './overwriteRequestHeaders'
import { overwriteRequestQueryParams } from './overwriteRequestQueryParams'
import { overwriteRequestPathVariables } from './overwriteRequestPathVariables'
import { overwriteRequestBaseUrl } from './overwriteRequestBaseUrl'
import { overwriteRequestBody } from './overwriteRequestBody'
import { overwriteRequestSecurity } from './overwriteRequestSecurity'
import { authForOperation } from '../security'
import { matchWildcard } from '../../../utils/matchWildcard'

export function applyOverwrites(
  result: PortmanCollection,
  op: PortmanOperation,
  setting: OverwriteRequestConfig,
  document?: OpenApiDocument,
  casing?: string
): void {
  const http = requestAt(result.collection, op.itemPath).http!
  const expandValue = createValueExpander(op, document, casing)
  overwriteRequestHeaders(http, setting.overwriteRequestHeaders, expandValue)
  const auth = authForOperation(result, op)
  if (
    setting.overwriteRequestHeaders?.some(h => h.key.toLowerCase() === 'authorization') &&
    auth &&
    auth !== 'inherit' &&
    ['basic', 'bearer', 'apikey'].includes(auth.type)
  ) {
    delete http.auth
    delete op.runtimeAuth
    op.disableAuth = true
  }
  if (setting.overwriteRequestQueryParams || setting.overwriteRequestPathVariables) {
    const params = overwriteRequestQueryParams(
      http,
      setting.overwriteRequestQueryParams,
      expandValue
    )
    const overridden = new Set(op.pathVariableOverrides || [])
    for (const change of setting.overwriteRequestPathVariables || []) {
      const before = new Set(params.filter(p => p.type === 'path').map(p => p.name))
      overwriteRequestPathVariables(http, params, [change], expandValue)
      const after = params.filter(p => p.type === 'path')
      for (const name of overridden) if (!after.some(p => p.name === name)) overridden.delete(name)
      for (const param of after) {
        const matches = change.key.includes('*')
          ? matchWildcard(param.name, change.key)
          : param.name === change.key
        if (matches && !change.remove && (change.value !== undefined || !before.has(param.name)))
          overridden.add(param.name)
      }
    }
    if (overridden.size) op.pathVariableOverrides = [...overridden]
    else delete op.pathVariableOverrides
    http.params = params
  }
  overwriteRequestBaseUrl(http, setting.overwriteRequestBaseUrl)
  overwriteRequestBody(result, op, http, setting.overwriteRequestBody, expandValue)
  overwriteRequestSecurity(result, op, http, setting.overwriteRequestSecurity)
}
