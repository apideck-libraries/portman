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
import { replaceOutput } from '../shared/outputReplacements'
import { toPostmanRequest, toPostmanResponse } from './request'
import { postmanDescription, authToPostman, runtimeAuthToPostman } from './auth'

export class PostmanPlugin implements OutputPlugin {
  readonly artifact = jsonArtifact
  export(input: PortmanCollection, options: ExportOptions): ExportResult {
    const report = newReport(input)
    // Work on a copy because translating native assertions may add entries.
    const copy = clone(input)
    copy.collection = aliasRequestServers(input)
    const byPath = new Map(Object.values(copy.operations).map(op => [op.itemPath.join('/'), op]))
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
        return renderRequest(item, location, defaults, byPath, options, report)
      })
    const collection = copy.collection
    const variables: any[] = [...(collection.request?.variables || [])]
    const firstEnv = collection.config?.environments?.[0]
    for (const v of firstEnv?.variables || [])
      if (v.name && !variables.some(x => x.name === v.name)) variables.push(v as any)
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
    finish(report)
    return { data: replaceOutput(root, input), report }
  }
}

function translateRuntime(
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
  report: ConversionReport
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
    request = toPostmanRequest({
      ...item.http,
      headers,
      auth: !item.http.auth || item.http.auth === 'inherit' ? defaults.auth : item.http.auth
    })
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
  translateRuntime(item, op, options, report)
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
