import { Version } from 'postman-collection'
import { jsonArtifact } from '../shared/artifacts'
import { clone } from '../../core/model'
import type {
  ConversionReport,
  ExportOptions,
  ExportResult,
  OutputPlugin,
  PortmanCollection,
  PortmanOperation
} from '../../core/model'
import { finish, newReport, renderScripts, unsupported } from '../shared/render'
import { aliasRequestServers } from '../../core/servers'
import { requestAt } from '../../core/model'
import { sourcePathTemplate } from '../../utils/pathParameters'
import { replaceOutput } from '../shared/outputReplacements'
import { toPostmanRequest, toPostmanResponse } from './request'
import { postmanDescription, authToPostman, runtimeAuthToPostman } from './auth'

/**
 * Translate a Portman collection into a Postman v2.1 collection.
 *
 * An output plugin receives the enriched Portman model and returns both the
 * format-specific data and a conversion report. The artifact describes how
 * the caller can save that data. Execution and publishing happen separately.
 * To add a format, implement OutputPlugin.export, translate the collection
 * and its operations, and return { data, report }. Use newReport, unsupported
 * and finish from shared/render to apply the compatibility policy. Provide
 * an artifact when the format can be written to disk.
 *
 * Register the implementation with registerOutputPlugin(format, plugin)
 * on the pipeline or Portman instance. See HttpPlugin for a text example
 * and BrunoPlugin for a directory example.
 */
export class PostmanPlugin implements OutputPlugin {
  // The pipeline uses this writer and extension when saving an export.
  readonly artifact = jsonArtifact
  export(input: PortmanCollection, options: ExportOptions): ExportResult {
    // Start with issues recorded during conversion or enrichment so the caller
    // receives a single compatibility report for the entire pipeline.
    const report = newReport(input)
    // Work on a copy because translating native assertions may add entries.
    const copy = clone(input)
    // Postman uses collection variables for distinct server URLs. Create
    // aliases in the export while keeping the Portman model unchanged.
    copy.collection = aliasRequestServers(input)
    // itemPath connects each request in the collection tree to its Portman
    // assertions and assignments. Names and URLs can change during enrichment.
    const byPath = new Map(Object.values(copy.operations).map(op => [op.itemPath.join('/'), op]))
    // Walk folders recursively, carrying inherited headers and authentication
    // to requests. Report settings that cannot be represented faithfully.
    const visit = (items: any[] = [], parent: number[] = [], defaults: any = {}): any[] =>
      items.map((item, index) => {
        const location = [...parent, index]
        if (item.items) {
          const request = item.request || {}
          if (request.variables?.length || request.actions?.length || request.settings) {
            report.issues.push({
              severity: 'error',
              capability: 'folder-defaults',
              message:
                'Unsupported folder variables, actions or settings: ' +
                (item.info?.name || 'Folder')
            })
          }
          if (request.scripts?.length)
            report.issues.push({
              severity: 'warning',
              capability: 'custom-script',
              message: 'Folder scripts require runtime translation'
            })
          const auth = request.auth && request.auth !== 'inherit' ? request.auth : defaults.auth
          let folderAuth
          try {
            folderAuth =
              request.auth && request.auth !== 'inherit' ? authToPostman(request.auth) : undefined
          } catch (error) {
            report.issues.push({
              severity: 'error',
              capability: 'authentication',
              message: (error as Error).message
            })
          }
          return {
            name: item.info?.name || 'Folder',
            item: visit(item.items, location, {
              auth,
              headers: [...(defaults.headers || []), ...(request.headers || [])]
            }),
            ...(folderAuth ? { auth: folderAuth } : {})
          }
        }
        return renderRequest(item, location, defaults, byPath, options, report, pathAliases)
      })
    // Assemble the Postman collection envelope and merge environment values
    // into collection variables. Request items are rendered by the tree walk.
    const collection = copy.collection
    const variables: any[] = [...(collection.request?.variables || [])]
    const pathAliases = new Map<string, Record<string, string>>()
    const configured = new Set(copy.metadata.configuredVariables || [])
    const firstEnv = collection.config?.environments?.[0]
    for (const v of firstEnv?.variables || [])
      if (v.name && !variables.some(x => x.name === v.name)) variables.push(v as any)
    // Embedded path parameters use Postman collection variables, since
    // :name only resolves a complete path segment. Keep explicit values.
    for (const op of Object.values(copy.operations)) {
      const path = op.source?.path
      const http = requestAt(collection, op.itemPath).http
      if (!path || !http?.url || !sourcePathTemplate(http.url, path).endsWith(path)) continue
      for (const param of http.params || []) {
        if (param.type !== 'path' || param.disabled) continue
        const embedded = path
          .split('/')
          .some(
            segment =>
              segment.includes('{' + param.name + '}') && segment !== '{' + param.name + '}'
          )
        if (!embedded || param.value === '{{' + param.name + '}}') continue
        // Configured variables intentionally supply the value for embedded
        // paths. Explicit request overwrites still take precedence.
        if (configured.has(param.name) && !op.pathVariableOverrides?.includes(param.name)) continue
        const existing = variables.find(v => v.name === param.name)
        if (!existing) variables.push({ name: param.name, value: param.value })
        else if (
          existing.value !== param.value ||
          (configured.has(param.name) && op.pathVariableOverrides?.includes(param.name))
        ) {
          let alias = 'portman_' + op.requestId + '_' + param.name
          let suffix = 1
          while (variables.some(v => v.name === alias))
            alias = 'portman_' + op.requestId + '_' + param.name + '_' + suffix++
          const aliases = pathAliases.get(op.requestId) || {}
          aliases[param.name] = alias
          pathAliases.set(op.requestId, aliases)
          variables.push({ name: alias, value: param.value })
        }
      }
    }
    const root: any = {
      info: {
        name: copy.metadata.name,
        ...(collection.info?.version
          ? { version: new Version(collection.info.version).toJSON() }
          : {}),
        ...(collection.docs ? { description: postmanDescription(collection.docs) } : {}),
        schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'
      },
      item: visit(collection.items, [], { headers: collection.request?.headers || [] }),
      variable: variables.map(v => {
        const value = v.value
        if (value && !Array.isArray(value) && typeof value === 'object' && 'data' in value) {
          return {
            key: v.name,
            value: JSON.parse(value.data),
            type: value.type
          }
        }
        return { key: v.name, value: value ?? '', type: 'string' }
      })
    }
    const rootAuth = copy.metadata.runtimeAuth
      ? runtimeAuthToPostman(copy.metadata.runtimeAuth, authToPostman(collection.request?.auth))
      : authToPostman(collection.request?.auth)
    if (rootAuth) root.auth = rootAuth
    if (collection.request?.actions?.length || collection.request?.settings) {
      report.issues.push({
        severity: 'error',
        capability: 'collection-defaults',
        message: 'Unsupported collection actions or settings'
      })
    }
    if (collection.request?.scripts?.length)
      report.issues.push({
        severity: 'warning',
        capability: 'custom-script',
        message: 'Collection scripts require runtime translation'
      })
    const globalScripts = (copy.metadata.globalScripts || []).filter(s => s.runtime === 'postman')
    if (copy.metadata.globalScripts?.some(s => s.runtime !== 'postman')) {
      report.issues.push({
        severity: 'warning',
        capability: 'custom-script',
        message: 'Custom collection script cannot run in Postman'
      })
    }
    if (globalScripts.length)
      root.event = globalScripts.map(s => ({
        listen: s.phase === 'before-request' ? 'prerequest' : 'test',
        script: { type: 'text/javascript', exec: s.code.split('\n') }
      }))
    // Strict compatibility errors stop the export here. Raw output
    // replacements are applied after translation, in the shared rule order.
    finish(report)
    return { data: replaceOutput(root, input), report }
  }
}

// Translate supported OpenCollection runtime features into Portman checks.
// This operates on the export copy, so repeated exports do not add checks.
function applyOpenCollectionRuntime(
  item: any,
  op: PortmanOperation,
  options: ExportOptions,
  report: ConversionReport
): void {
  const settings = item.settings || {}
  if (
    (settings.timeout && settings.timeout !== 'inherit') ||
    settings.followRedirects === false ||
    settings.forwardAuthorizationHeader === true ||
    settings.omitHeaders?.length ||
    (settings.maxRedirects !== undefined &&
      settings.maxRedirects !== 'inherit' &&
      settings.maxRedirects !== 5) ||
    (settings.httpVersion && !['inherit', 'auto'].includes(settings.httpVersion)) ||
    settings.encodeUrl === false
  ) {
    report.issues.push({
      severity: 'error',
      capability: 'request-settings',
      requestId: op.requestId,
      message: 'Postman cannot preserve these request settings'
    })
  }
  for (const a of item.runtime?.assertions || []) {
    if (a.expression === 'res.status' && a.operator === 'eq' && Number.isFinite(Number(a.value))) {
      op.assertions.push({
        type: 'status',
        name: a.description || 'Response status',
        code: Number(a.value)
      })
    } else
      unsupported(
        report,
        options,
        op,
        a.description || a.expression,
        'Cannot translate OpenCollection assertion ' + a.expression
      )
  }
  if (item.runtime?.actions?.length || item.runtime?.variables?.length) {
    report.issues.push({
      severity: 'error',
      capability: 'request-runtime',
      requestId: op.requestId,
      message: 'Unsupported OpenCollection actions or variables'
    })
  }
  for (let index = 0; index < (item.runtime?.scripts?.length || 0); index++) {
    report.issues.push({
      severity: 'warning',
      capability: 'custom-script',
      requestId: op.requestId,
      message: 'OpenCollection script requires runtime translation'
    })
  }
}

function renderRequest(
  item: any,
  location: number[],
  defaults: any,
  byPath: Map<string, PortmanOperation>,
  options: ExportOptions,
  report: ConversionReport,
  pathAliases: Map<string, Record<string, string>>
): unknown {
  if (!item.http) {
    report.issues.push({
      severity: 'error',
      capability: 'request-type',
      message: 'Postman export supports HTTP requests only'
    })
    return null
  }
  const op = byPath.get(location.join('/'))
  if (!op) throw new Error('Missing request identity: ' + location.join('/'))
  let request: any
  try {
    const headers = [...(defaults.headers || [])]
    for (const header of item.http.headers || []) {
      const index = headers.findIndex(h => h.name.toLowerCase() === header.name.toLowerCase())
      if (index >= 0) headers[index] = header
      else headers.push(header)
    }
    request = toPostmanRequest(
      {
        ...item.http,
        headers,
        auth: !item.http.auth || item.http.auth === 'inherit' ? defaults.auth : item.http.auth
      },
      op.source?.path,
      pathAliases.get(op.requestId)
    )
    if (op.runtimeAuth) request.auth = runtimeAuthToPostman(op.runtimeAuth, request.auth)
    if (op.disableAuth) request.auth = { type: 'noauth' }
  } catch (error) {
    report.issues.push({
      severity: 'error',
      capability: 'request',
      requestId: op.requestId,
      message: (error as Error).message
    })
    return null
  }
  applyOpenCollectionRuntime(item, op, options, report)
  // Compile structured checks and assignments for the target runtime.
  // Custom scripts for other runtimes are reported by renderScripts.
  const scripts = renderScripts(op, 'postman', options, report)
  const event = scripts.map(s => ({
    listen: s.phase === 'before-request' ? 'prerequest' : 'test',
    script: { type: 'text/javascript', exec: s.code.split('\n') }
  }))
  if (item.docs || item.info?.description) request.description = item.docs || item.info?.description
  const examples: any[] = item.examples || []
  const saved =
    op.savedResponses || examples.map((e, i) => ({ example: i, name: e.name || 'Example' }))
  const responses: any[] = []
  for (const { example, name } of saved) {
    if (!examples[example]) continue
    try {
      responses.push(toPostmanResponse(examples[example], item.http, name))
    } catch (error) {
      report.issues.push({
        severity: 'warning',
        capability: 'response-example',
        requestId: op.requestId,
        message: 'Saved response skipped: ' + (error as Error).message
      })
    }
  }
  return {
    name: item.info?.name || op.requestId,
    request,
    ...(responses.length ? { response: responses } : {}),
    ...(event.length ? { event } : {})
  }
}
