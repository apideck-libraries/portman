import { rawJsonTemplate } from '../../utils/jsonTemplates'
import { writeOpenCollection } from './write'
import type { OpenCollection } from '@opencollection/types'
import type { OutputArtifact } from '../../core/model'
import { clone, requestAt } from '../../core/model'
import type { ExportOptions, ExportResult, OutputPlugin, PortmanCollection } from '../../core/model'
import { finish, newReport, renderScripts } from '../shared/render'
import { validateOpenCollection } from '../../core/openCollectionValidation'
import { replaceOutput } from '../shared/outputReplacements'
import { prepareBrunoVariables } from '../shared/brunoVariables'
import { assignmentActions } from './assignmentActions'

function hasFolderScripts(collection: OpenCollection, location: number[]): boolean {
  let items: any[] = collection.items || []
  for (const index of location.slice(0, -1)) {
    const folder = items[index]
    if (folder?.request?.scripts?.length) return true
    items = folder?.items || []
  }
  return false
}

// Bruno may parse the URL before resolving its variables when applying query
// authentication. Put the key directly on the request URL for both layouts.
function materializeQueryApiKeys(collection: OpenCollection, input: PortmanCollection): void {
  const operations = new Map(Object.values(input.operations).map(op => [op.itemPath.join('/'), op]))
  const requests: { item: any; auth: any }[] = []
  const visit = (items: any[] = [], parent: number[] = [], inherited?: any): void => {
    items.forEach((item, index) => {
      const location = [...parent, index]
      if (item.items) {
        const auth = item.request?.auth
        visit(item.items, location, auth && auth !== 'inherit' ? auth : inherited)
      } else if (item.http) {
        const op = operations.get(location.join('/'))
        const auth = item.http.auth
        requests.push({
          item,
          auth: op?.disableAuth ? undefined : auth && auth !== 'inherit' ? auth : inherited
        })
      }
    })
  }
  visit(collection.items, [], collection.request?.auth)
  if (!requests.some(({ auth }) => auth?.type === 'apikey' && auth.placement === 'query')) return

  // OpenCollection has no explicit no-auth value. Resolve inheritance before
  // removing it so public requests cannot acquire another request's key.
  if (collection.request) delete collection.request.auth
  const clearFolderAuth = (items: any[] = []): void => {
    for (const item of items) {
      if (!item.items) continue
      if (item.request) delete item.request.auth
      clearFolderAuth(item.items)
    }
  }
  clearFolderAuth(collection.items)
  const encode = (value: string): string =>
    String(value)
      .split(/(\{\{[^{}]+\}\})/g)
      .map(part => (part.startsWith('{{') ? part : encodeURIComponent(part)))
      .join('')
  for (const { item, auth } of requests) {
    if (auth?.type !== 'apikey' || auth.placement !== 'query') {
      if (auth && auth !== 'inherit') item.http.auth = clone(auth)
      else delete item.http.auth
      continue
    }
    if (!auth.key || auth.value === undefined || auth.value === null)
      throw new Error('A query API key requires a name and value: ' + item.info?.name)
    const url = String(item.http.url || '')
    const hashIndex = url.indexOf('#')
    const hash = hashIndex < 0 ? '' : url.slice(hashIndex)
    const address = hashIndex < 0 ? url : url.slice(0, hashIndex)
    const queryIndex = address.indexOf('?')
    const base = queryIndex < 0 ? address : address.slice(0, queryIndex)
    const key = encode(auth.key)
    const query =
      queryIndex < 0
        ? []
        : address
            .slice(queryIndex + 1)
            .split('&')
            .filter(Boolean)
    const retained = query.filter((part: string) => !new URLSearchParams(part).has(auth.key))
    retained.push(key + '=' + encode(auth.value))
    item.http.url = base + '?' + retained.join('&') + hash
    item.http.params = (item.http.params || []).filter(
      (param: any) => param.type !== 'query' || param.name !== auth.key
    )
    delete item.http.auth
  }
}

/**
 * Export the OpenCollection request model with Portman enrichments rendered
 * for Bruno-compatible execution. The internal Portman model also carries
 * structured checks and metadata that are not OpenCollection fields.
 *
 * Return the OpenCollection document and compatibility report from export. The
 * artifact handles the bundled YAML file or directory layout when writing.
 */
export class OpenCollectionPlugin implements OutputPlugin {
  // Layout controls both the file extension and the writer.
  readonly artifact: OutputArtifact = {
    extension: options => (options.layout === 'directory' ? '' : '.yml'),
    write: (data, destination, options) =>
      writeOpenCollection(data as OpenCollection, destination, options.layout || 'bundled')
  }
  export(original: PortmanCollection, options: ExportOptions): ExportResult {
    const input = prepareBrunoVariables(original)
    const report = newReport(input)
    // Render into a copy so another export can reuse the original model.
    const collection = clone(input.collection)
    collection.bundled = options.layout !== 'directory'
    if (input.metadata.runtimeAuth) {
      report.issues.push({
        severity: 'error',
        capability: 'authentication',
        message: 'Collection authentication requires Postman-specific settings'
      })
    }
    // Each operation points into the collection tree using itemPath.
    // Render its structured checks and assignments into runtime scripts.
    for (const op of Object.values(input.operations)) {
      const item = requestAt(collection, op.itemPath)
      const body = item.http?.body
      if (body && !Array.isArray(body) && body.type === 'json')
        body.data = rawJsonTemplate(body.data)
      if (op.runtimeAuth) {
        report.issues.push({
          severity: 'error',
          capability: 'authentication',
          requestId: op.requestId,
          message: 'Request authentication requires Postman-specific settings'
        })
      }
      // Bruno's declarative assertion reporter uses the expression as its title.
      // Render generated checks as named tests to preserve Portman's report titles.
      const actions =
        options.format === 'opencollection'
          ? assignmentActions(
              op,
              options.logAssignVariables,
              Boolean(
                collection.request?.scripts?.length ||
                input.metadata.globalScripts?.some(script => script.phase === 'tests') ||
                item.runtime?.scripts?.length ||
                item.runtime?.assertions?.length ||
                hasFolderScripts(collection, op.itemPath)
              )
            )
          : undefined
      if (actions) {
        item.runtime ||= {}
        item.runtime.actions = [...actions, ...(item.runtime.actions || [])]
      }
      const scripts = renderScripts(
        actions ? { ...op, variableAssignments: [] } : op,
        'bruno',
        options,
        report
      )
      if (scripts.length) {
        item.runtime ||= {}
        item.runtime.scripts ||= []
        item.runtime.scripts.push(...scripts.map(s => ({ type: s.phase, code: s.code })))
      }
    }
    if (Object.values(input.operations).some(op => op.disableAuth)) {
      // OpenCollection has no explicit no-auth value. Move inherited auth
      // onto the requests that need it so disabled requests cannot inherit it.
      const byPath = new Map(Object.values(input.operations).map(op => [op.itemPath.join('/'), op]))
      const rootAuth = collection.request?.auth
      if (collection.request) delete collection.request.auth
      const visit = (items: any[] = [], parent: number[] = [], inherited?: any): void => {
        items.forEach((item, index) => {
          const location = [...parent, index]
          if (item.items) {
            const auth = item.request?.auth
            const effective = auth && auth !== 'inherit' ? auth : inherited
            if (item.request) delete item.request.auth
            visit(item.items, location, effective)
          } else if (item.http) {
            const op = byPath.get(location.join('/'))
            const auth = item.http.auth
            if (op?.disableAuth) delete item.http.auth
            else if ((!auth || auth === 'inherit') && inherited) item.http.auth = clone(inherited)
          }
        })
      }
      visit(collection.items, [], rootAuth)
    }
    if (options.format === 'opencollection') materializeQueryApiKeys(collection, input)
    // Collection scripts need the same runtime compatibility checks as
    // request scripts. Unsupported features are recorded in the report.
    for (const script of input.metadata.globalScripts || []) {
      if (script.runtime === 'bruno') {
        collection.request ||= {}
        collection.request.scripts ||= []
        collection.request.scripts.push({ type: script.phase, code: script.code })
      } else {
        report.issues.push({
          severity: 'warning',
          capability: 'custom-script',
          message: 'Custom ' + script.runtime + ' collection script cannot run in Bruno'
        })
      }
    }
    // Apply output replacements before validating the final document.
    // finish rejects reports containing errors.
    const output = replaceOutput(collection, input)
    validateOpenCollection(output)
    finish(report)
    return { data: output, report }
  }
}
