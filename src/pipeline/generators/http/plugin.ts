import { ExportOptions, ExportResult, OutputPlugin, PortmanCollection } from '../../core/model'
import { textArtifact } from '../shared/artifacts'
import {
  bodyContentType,
  effectiveAuth,
  selectedBody,
  variableValueString
} from '../../utils/requestParts'
import { finish, newReport, unsupported } from '../shared/render'
import { rawJsonTemplate } from '../../utils/jsonTemplates'
import { orderedReplacements, replaceText } from '../../core/replacements'
import { aliasRequestServers } from '../../core/servers'

function encode(value: string): string {
  return value
    .split(/(\{\{[^{}]+\}\})/g)
    .map(part => (part.startsWith('{{') ? part : encodeURIComponent(part)))
    .join('')
}

/**
 * Export requests as a portable .http text file.
 *
 * This format has no shared assertion or script runtime. Report unsupported
 * enrichments rather than silently dropping them. Strict mode rejects omitted
 * assertions, while warn mode explicitly allows them.
 */
export class HttpPlugin implements OutputPlugin {
  // The artifact writes text with the .http extension.
  readonly artifact = textArtifact
  export(input: PortmanCollection, options: ExportOptions): ExportResult {
    const report = newReport(input)
    // Preserve distinct server URLs using variables, without changing input.
    const collection = aliasRequestServers(input)
    const issue = (
      capability: string,
      message: string,
      requestId?: string,
      severity: 'warning' | 'error' = 'error'
    ) => report.issues.push({ severity, capability, message, requestId })
    if (input.metadata.runtimeAuth)
      issue('authentication', 'Postman-specific authentication cannot be exported to .http')
    if (input.metadata.globalScripts?.length)
      issue(
        'custom-script',
        'Collection scripts cannot run in portable .http',
        undefined,
        'warning'
      )
    // Emit collection variables and the first environment as .http
    // declarations. Report additional environments that cannot be included.
    const variables = new Map<string, string>()
    for (const variable of collection.request?.variables || []) {
      if (!variable.disabled) variables.set(variable.name, variableValueString(variable.value))
    }
    const environments = collection.config?.environments || []
    if (environments.length > 1)
      issue('environment', 'Only the first environment is included in .http', undefined, 'warning')
    for (const variable of environments[0]?.variables || []) {
      if (!variable.disabled && !('secret' in variable) && variable.name)
        variables.set(variable.name, variableValueString(variable.value))
    }
    if (collection.request?.actions?.length)
      issue('variable-assignment', 'Collection actions cannot run in portable .http')
    if (collection.request?.scripts?.length)
      issue(
        'custom-script',
        'Collection scripts cannot run in portable .http',
        undefined,
        'warning'
      )
    // Match each request's tree position to its Portman operation. Folder
    // traversal carries inherited authentication and headers.
    const byPath = new Map(Object.values(input.operations).map(op => [op.itemPath.join('/'), op]))
    const requests: string[] = []
    const visit = (
      items: any[] = [],
      parent: number[] = [],
      defaults: any = collection.request || {}
    ): void => {
      items.forEach((item, index) => {
        const location = [...parent, index]
        if (item.items) {
          const folder = item.request || {}
          if (
            folder.variables?.length ||
            folder.actions?.length ||
            folder.scripts?.length ||
            folder.settings
          )
            issue(
              'folder-defaults',
              'Folder variables, actions, scripts and settings cannot be represented in .http'
            )
          visit(item.items, location, {
            auth: folder.auth && folder.auth !== 'inherit' ? folder.auth : defaults.auth,
            headers: [...(defaults.headers || []), ...(folder.headers || [])],
            settings: defaults.settings
          })
          return
        }
        const op = byPath.get(location.join('/'))
        if (!op) throw new Error('Missing request identity: ' + location.join('/'))
        const id = op.requestId
        if (!item.http) {
          issue('request-type', 'Only HTTP requests can be exported to .http', id)
          return
        }
        const http = item.http
        // The text format cannot execute checks or assignments. Record each
        // omitted assertion so callers can inspect the compatibility report.
        for (const assertion of op.assertions)
          unsupported(
            report,
            options,
            op,
            assertion.name,
            'Portable .http cannot represent ' + assertion.name
          )
        for (const assertion of item.runtime?.assertions || [])
          unsupported(
            report,
            options,
            op,
            assertion.description || assertion.expression,
            'Portable .http cannot represent ' + assertion.expression
          )
        if (op.variableAssignments.length || item.runtime?.actions?.length)
          issue('variable-assignment', 'Portable .http cannot represent variable assignments', id)
        if (op.scripts.length || item.runtime?.scripts?.length)
          issue('custom-script', 'Request scripts cannot run in portable .http', id, 'warning')
        if (item.runtime?.variables?.length)
          issue('variable', 'Request-scoped variables cannot be represented in .http', id)
        if (op.runtimeAuth)
          issue('authentication', 'Postman-specific authentication cannot be exported to .http', id)
        const settings = { ...defaults.settings?.http, ...item.settings }
        const standard: Record<string, unknown> = {
          encodeUrl: true,
          timeout: 0,
          followRedirects: true,
          maxRedirects: 5,
          forwardAuthorizationHeader: false,
          httpVersion: 'auto'
        }
        if (
          Object.entries(settings).some(
            ([key, value]) => value !== 'inherit' && value !== standard[key]
          )
        )
          issue('request-settings', 'Request settings cannot be represented in portable .http', id)
        // Resolve path parameters, query values, headers and authentication
        // into the request line and headers understood by .http clients.
        let url: string = http.url || ''
        const query: { key: string; value: string; disabled?: boolean }[] = []
        for (const param of http.params || []) {
          if (param.type === 'query') {
            query.push({
              key: encode(param.name),
              value: encode(param.value),
              disabled: param.disabled
            })
            continue
          }
          if (param.disabled) continue
          if (param.type === 'path') {
            const escaped = param.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            url = url
              .replace(new RegExp(':' + escaped + '(?=/|[?#]|$)', 'g'), encode(param.value))
              .replace('{' + param.name + '}', encode(param.value))
          }
        }
        const headers = new Map<string, { name: string; value: string }>()
        for (const header of [...(defaults.headers || []), ...(http.headers || [])]) {
          const key = header.name.toLowerCase()
          if (header.disabled) headers.delete(key)
          else headers.set(key, header)
        }
        const auth = effectiveAuth(http.auth, defaults.auth, op.disableAuth)
        if (auth && auth !== 'inherit') {
          if (auth.type === 'bearer')
            headers.set('authorization', {
              name: 'Authorization',
              value: 'Bearer ' + (auth.token || '')
            })
          else if (
            auth.type === 'basic' &&
            !/\{\{/.test((auth.username || '') + (auth.password || ''))
          )
            headers.set('authorization', {
              name: 'Authorization',
              value:
                'Basic ' +
                Buffer.from((auth.username || '') + ':' + (auth.password || '')).toString('base64')
            })
          else if (auth.type === 'apikey' && auth.key) {
            if (auth.placement === 'query')
              query.push({ key: encode(auth.key), value: encode(auth.value || '') })
            else headers.set(auth.key.toLowerCase(), { name: auth.key, value: auth.value || '' })
          } else issue('authentication', 'Unsupported .http authentication: ' + auth.type, id)
        }
        const hash = url.indexOf('#')
        const fragment = hash < 0 ? '' : url.slice(hash)
        if (hash >= 0) url = url.slice(0, hash)
        const queryIndex = url.indexOf('?')
        const existing =
          queryIndex < 0
            ? []
            : url
                .slice(queryIndex + 1)
                .split('&')
                .filter(Boolean)
        if (queryIndex >= 0) url = url.slice(0, queryIndex)
        const consumed = new Set<number>()
        for (const param of query) {
          const index = existing.findIndex(
            (part, i) => !consumed.has(i) && part.split('=')[0] === param.key
          )
          const value = param.disabled ? '' : param.key + '=' + param.value
          if (index >= 0) {
            existing[index] = value
            consumed.add(index)
          } else if (value) {
            existing.push(value)
            consumed.add(existing.length - 1)
          }
        }
        if (existing.some(Boolean)) url += '?' + existing.filter(Boolean).join('&')
        url += fragment
        // Only serialize body types supported by this portable format.
        const body = selectedBody(http.body)
        let payload = ''
        if (body && ['json', 'text', 'xml', 'sparql'].includes(body.type)) {
          payload = body.type === 'json' ? rawJsonTemplate(body.data) : body.data
          if (!headers.has('content-type'))
            headers.set('content-type', {
              name: 'Content-Type',
              value: bodyContentType(body.type)!
            })
        } else if (body?.type === 'form-urlencoded') {
          payload = body.data
            .filter((v: any) => !v.disabled)
            .map((v: any) => encode(v.name) + '=' + encode(v.value))
            .join('&')
          if (!headers.has('content-type'))
            headers.set('content-type', {
              name: 'Content-Type',
              value: bodyContentType(body.type)!
            })
        } else if (body) issue('request-body', 'Unsupported .http body: ' + body.type, id)
        const name = String(item.info?.name || id).replace(/[\r\n]/g, ' ')
        requests.push(
          [
            '### ' + name,
            http.method + ' ' + url,
            ...Array.from(headers.values(), h => h.name + ': ' + h.value),
            ...(payload ? ['', payload] : [])
          ].join('\n')
        )
      })
    }
    visit(collection.items)
    // Reject incompatible exports before returning the final text. Apply
    // replacements after rendering so they can also affect declarations.
    finish(report)
    const declarations = Array.from(variables, ([name, value]) => '@' + name + ' = ' + value)
    const data = replaceText(
      [...declarations, ...requests].join('\n\n') + '\n',
      orderedReplacements(input)
    )
    return { data, report }
  }
}
