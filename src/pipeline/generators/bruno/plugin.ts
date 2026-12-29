import type { OpenCollection } from '@opencollection/types'
import {
  ConversionReport,
  ExportOptions,
  ExportResult,
  OutputPlugin,
  PortmanCollection
} from '../../core/model'
import { OpenCollectionPlugin } from '../opencollection'
import { writeBrunoCollection } from './write'
import { requestAt } from '../../core/model'
import type { OutputArtifact } from '../../core/model'
import { safeFileSegment } from '../../utils/safeFileSegment'
import { sourcePathTemplate } from '../../utils/pathParameters'
import { finish } from '../shared/render'
import { jsonArtifact } from '../shared/artifacts'

export interface BrunoArtifact {
  files: Record<string, string>
}

// Keep Bruno's representation and serializers inside the output adapter.
const bruno: {
  openCollectionToBruno: (collection: OpenCollection) => any
  jsonToBruV2: (value: any) => string
  jsonToCollectionBru: (value: any) => string
  envJsonToBruV2: (value: any) => string
  // oxlint-disable-next-line typescript/no-var-requires
} = { ...require('@usebruno/converters'), ...require('@usebruno/lang') }

// Bruno CLI sends the URL query string. Keep its parameter blocks in sync
// with that string so exported requests also work when run from disk.
function brunoRequestUrl(url: string, params: any[] = []): string {
  const declared = params.filter(param => param.type === 'query')
  if (!declared.length) return url
  const query = declared.filter(param => param.enabled !== false)
  const encode = (value: string) =>
    String(value ?? '')
      .split(/(\{\{[^{}]+\}\})/g)
      .map(part => (part.startsWith('{{') ? part : encodeURIComponent(part)))
      .join('')
  const hashIndex = url.indexOf('#')
  const hash = hashIndex < 0 ? '' : url.slice(hashIndex)
  const address = hashIndex < 0 ? url : url.slice(0, hashIndex)
  const queryIndex = address.indexOf('?')
  const base = queryIndex < 0 ? address : address.slice(0, queryIndex)
  const existing =
    queryIndex < 0
      ? []
      : address
          .slice(queryIndex + 1)
          .split('&')
          .filter(Boolean)
  const keys = new Set(declared.map(param => encode(param.name)))
  const retained = existing.filter(part => !keys.has(part.split('=')[0]))
  const entries = query.map(param => encode(param.name) + '=' + encode(param.value))
  const search = [...retained, ...entries].join('&')
  return base + (search ? '?' + search : '') + hash
}

// Both Bruno layouts must use the same request URLs and encoding settings.
function prepareBrunoRequests(items: any[] = []): void {
  for (const item of items) {
    if (item.type === 'folder') prepareBrunoRequests(item.items)
    if (item.type !== 'http-request') continue
    const request = item.request
    request.url = brunoRequestUrl(request.url, request.params)
    if (/\}\}:/.test(request.url.split(/[?#]/)[0])) {
      item.settings = { ...item.settings, encodeUrl: false }
    }
  }
}

// Bruno CLI does not reliably apply query API key authentication. Resolve
// inheritance here and put the key on each affected request before URL
// preparation. Disable that request's auth to prevent duplicate credentials
// if the runtime also supports query API keys.
function materializeQueryApiKeys(converted: any, report: ConversionReport): void {
  const effectiveAuth = (auth: any, inherited: any): any =>
    !auth || auth.mode === 'inherit' ? inherited : auth

  const visit = (items: any[] = [], inherited?: any): void => {
    for (const item of items) {
      if (item.type === 'folder') {
        visit(item.items, effectiveAuth(item.root?.request?.auth, inherited))
        continue
      }
      if (item.type !== 'http-request') continue
      const request = item.request
      const auth = effectiveAuth(request.auth, inherited)
      if (auth?.mode !== 'apikey' || auth.apikey?.placement !== 'queryparams') continue
      const { key, value } = auth.apikey
      if (!key || value === undefined || value === null) {
        report.issues.push({
          severity: 'error',
          capability: 'authentication',
          message: 'A Bruno query API key requires a name and value: ' + item.name
        })
        continue
      }
      const params = request.params || []
      const index = params.findIndex((p: any) => p.type === 'query' && p.name === key)
      const entry = {
        ...(index >= 0 ? params[index] : {}),
        name: key,
        value,
        type: 'query',
        enabled: true
      }
      request.params = params.filter(
        (p: any, i: number) => p.type !== 'query' || p.name !== key || i === index
      )
      if (index >= 0) request.params[index] = entry
      else request.params.push(entry)
      request.auth = { mode: 'none' }
    }
  }
  visit(converted.items, converted.root?.request?.auth)
}

// Bruno only resolves :name when it occupies a complete path segment.
// Use request variables for embedded parameters, retaining their values for
// editing in Bruno. Whole-segment parameters can use Bruno's path parameters.
function completeEmbeddedPaths(
  collection: OpenCollection,
  input: PortmanCollection,
  report: ConversionReport
): void {
  for (const op of Object.values(input.operations)) {
    const path = op.source?.path
    const item = requestAt(collection, op.itemPath)
    const http = item.http
    if (!path || !http?.url) continue
    const template = sourcePathTemplate(http.url, path)
    const index = template.lastIndexOf(path)
    if (index < 0) continue
    const resolved = path
      .split('/')
      .map(segment => {
        if (/^\{[^{}]+\}$/.test(segment)) return ':' + segment.slice(1, -1)
        return segment.replace(/\{([^{}]+)\}/g, (match, name: string) => {
          const param = http.params?.find(p => p.type === 'path' && p.name === name)
          if (!param || param.disabled) return match
          if (/[/?#]/.test(String(param.value))) {
            report.issues.push({
              severity: 'warning',
              capability: 'bruno-embedded-path-encoding',
              requestId: op.requestId,
              message:
                'Embedded path parameter ' +
                name +
                ' contains URL delimiters. Encode its value before running in Bruno.'
            })
          }
          const reference = '{{' + name + '}}'
          if (param.value !== reference) {
            item.runtime ||= {}
            item.runtime.variables ||= []
            const existing = item.runtime.variables.find(variable => variable.name === name)
            if (existing) existing.value = param.value
            else item.runtime.variables.push({ name, value: param.value })
          }
          return reference
        })
      })
      .join('/')
    http.url = template.slice(0, index) + resolved + template.slice(index + path.length)
  }
}

// Expose redirect responses by default, while respecting explicit request settings.
function configureRedirectDefaults(collection: OpenCollection, input: PortmanCollection): void {
  for (const op of Object.values(input.operations)) {
    const item = requestAt(collection, op.itemPath)
    item.settings ||= {}
    if (item.settings.followRedirects === undefined) item.settings.followRedirects = false
  }
}

function combineScripts(collection: OpenCollection): void {
  const combine = (owner: any) => {
    if (!owner?.scripts) return
    const grouped = new Map<string, string[]>()
    for (const script of owner.scripts) {
      const codes = grouped.get(script.type) || []
      codes.push(script.code)
      grouped.set(script.type, codes)
    }
    owner.scripts = Array.from(grouped, ([type, codes]) => ({ type, code: codes.join('\n') }))
  }
  combine(collection.request)
  const visit = (items: any[] = []) => {
    for (const item of items) {
      combine(item.request)
      combine(item.runtime)
      if (item.items) visit(item.items)
    }
  }
  visit(collection.items)
}

/**
 * Export a Bruno collection as a map of relative file paths to contents.
 *
 * This plugin reuses the OpenCollection export to render Portman checks for
 * Bruno, then converts that document into Bruno's directory and .bru files.
 * The artifact writes the resulting files to the destination.
 */
export class BrunoPlugin implements OutputPlugin {
  // An empty extension indicates a directory artifact.
  readonly artifact: OutputArtifact = {
    extension: () => '',
    write: (data, destination) => writeBrunoCollection(data as BrunoArtifact, destination)
  }
  export(input: PortmanCollection, options: ExportOptions): ExportResult {
    // Reuse the OpenCollection plugin's compatibility checks and scripts.
    // Propagate its report so callers see any unsupported features.
    const rendered = new OpenCollectionPlugin().export(input, {
      ...options,
      // Bruno materializes query keys after conversion using its own auth scopes.
      format: options.format
    })
    const collection = rendered.data as OpenCollection
    completeEmbeddedPaths(collection, input, rendered.report)
    configureRedirectDefaults(collection, input)
    for (const op of Object.values(input.operations)) {
      if (op.source?.additional && op.source.method !== op.source.method.toUpperCase()) {
        rendered.report.issues.push({
          severity: options.compatibility === 'warn' ? 'warning' : 'error',
          capability: 'http-method-casing',
          requestId: op.requestId,
          message: 'Bruno CLI uppercases HTTP methods and cannot preserve ' + op.source.method
        })
      }
    }
    finish(rendered.report)
    // The converter accepts one script per phase. Preserve the order of generated and custom scripts.
    combineScripts(collection)
    // Keep Bruno-specific models and serializers inside this adapter.
    const converted = bruno.openCollectionToBruno(collection)
    materializeQueryApiKeys(converted, rendered.report)
    finish(rendered.report)
    prepareBrunoRequests(converted.items)
    if (options.format === 'bruno-json') {
      for (const environment of converted.environments || []) {
        for (const variable of environment.variables || []) {
          if (variable.secret) variable.value = ''
        }
      }
      return { data: converted, report: rendered.report }
    }
    const files: Record<string, string> = {
      'bruno.json': JSON.stringify(converted.brunoConfig, null, 2) + '\n',
      'collection.bru': bruno.jsonToCollectionBru({ ...converted.root, ...converted.root?.request })
    }
    // Sanitize names and resolve collisions before creating file paths.
    for (const environment of converted.environments || []) {
      const base = safeFileSegment(environment.name)
      let name = base
      let index = 1
      while (files['environments/' + name + '.bru']) name = base + '_' + index++
      files['environments/' + name + '.bru'] = bruno.envJsonToBruV2(environment)
    }
    // Folders become directories with folder.bru, and requests become
    // individual .bru files. Reserve Bruno's own names within each folder.
    const visit = (items: any[] = [], prefix = ''): void => {
      const used = new Set(['folder', 'collection', 'bruno', 'environments'])
      for (const [position, item] of items.entries()) {
        const seq = position + 1
        const base = safeFileSegment(item.name || 'request')
        let name = base
        let index = 1
        while (used.has(name.toLowerCase())) name = base + '_' + index++
        used.add(name.toLowerCase())
        const location = prefix + name
        if (item.type === 'folder') {
          files[location + '/folder.bru'] = bruno.jsonToCollectionBru({
            ...item.root,
            ...item.root?.request,
            meta: { ...item.root?.meta, name: item.name, seq }
          })
          visit(item.items, location + '/')
        } else if (item.type === 'http-request') {
          const request = item.request
          files[location + '.bru'] = bruno.jsonToBruV2({
            meta: {
              name: item.name,
              type: 'http',
              seq,
              tags: [...(item.tags || [])]
            },
            http: {
              method: [
                'GET',
                'POST',
                'PUT',
                'PATCH',
                'DELETE',
                'HEAD',
                'OPTIONS',
                'TRACE',
                'CONNECT'
              ].includes(request.method)
                ? request.method.toLowerCase()
                : request.method,
              url: request.url,
              auth: request.auth?.mode || 'none',
              body: request.body?.mode || 'none'
            },
            params: request.params,
            body: request.body,
            headers: request.headers,
            auth: request.auth,
            script: request.script,
            vars: request.vars,
            assertions: request.assertions,
            tests: request.tests,
            settings: item.settings || {},
            docs: request.docs
          })
        } else throw new Error('Unsupported Bruno item: ' + item.type)
      }
    }
    visit(converted.items)
    // Return the file map without writing it, allowing callers to inspect
    // the export or use the artifact writer separately.
    return { data: { files } satisfies BrunoArtifact, report: rendered.report }
  }
}

/** Bruno's single-file JSON export, suitable for importing into Bruno. */
export class BrunoJsonPlugin extends BrunoPlugin {
  readonly artifact: OutputArtifact = jsonArtifact
}
