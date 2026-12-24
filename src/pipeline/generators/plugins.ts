import { postmanJsonTemplate, rawJsonTemplate } from '../core/jsonTemplates'
import fs from '../../utils/filesystem'
import path from 'path'
import { STATUS_CODES } from 'http'
import YAML from 'yaml'
import { Url, Version } from 'postman-collection'
import type { OpenCollection } from '@opencollection/types'
import {
  clone,
  ExportOptions,
  ExportResult,
  OutputPlugin,
  PortmanCollection,
  RuntimeAuthentication,
  requestAt
} from '../core/model'
import { finish, newReport, renderScripts, unsupported } from './render'
import { validateOpenCollection } from '../input/openapi'
import { orderedReplacements, replaceValues } from '../core/replacements'
import { aliasRequestServers } from '../core/servers'

function replaceOutput<T>(data: T, collection: PortmanCollection): T {
  return replaceValues(data, orderedReplacements(collection))
}

function postmanDescription(description: any): any {
  return typeof description === 'string'
    ? { content: description, type: 'text/plain' }
    : description
}

function authToPostman(auth: any): any {
  if (!auth || auth === 'inherit') return undefined
  if (
    !['apikey', 'basic', 'bearer', 'digest', 'ntlm', 'awsv4', 'oauth1', 'oauth2'].includes(
      auth.type
    )
  ) {
    throw new Error('Unsupported request authentication: ' + auth.type)
  }
  const type = auth.type
  const fields: Record<string, unknown> = {}
  if (type === 'oauth2') {
    const grants: Record<string, string> = {
      client_credentials: 'client_credentials',
      resource_owner_password_credentials: 'password',
      authorization_code: 'authorization_code',
      implicit: 'implicit'
    }
    if (!grants[auth.flow]) throw new Error('Unsupported OAuth 2 flow: ' + auth.flow)
    Object.assign(fields, {
      grant_type: grants[auth.flow],
      authUrl: auth.authorizationUrl,
      accessTokenUrl: auth.accessTokenUrl,
      refreshTokenUrl: auth.refreshTokenUrl,
      redirect_uri: auth.callbackUrl,
      scope: auth.scope,
      state: auth.state,
      clientId: auth.credentials?.clientId,
      clientSecret: auth.credentials?.clientSecret,
      client_authentication: auth.credentials?.placement === 'body' ? 'body' : undefined,
      username: auth.resourceOwner?.username,
      password: auth.resourceOwner?.password,
      usePkce: auth.pkce ? !auth.pkce.disabled : undefined,
      codeChallengeMethod: auth.pkce?.method
    })
    if (auth.tokenConfig?.placement?.query) fields.addTokenTo = 'queryParams'
  } else {
    const names: Record<string, string> = {
      placement: 'in',
      accessKeyId: 'accessKey',
      secretAccessKey: 'secretKey',
      accessToken: 'token',
      accessTokenSecret: 'tokenSecret',
      callbackUrl: 'callback'
    }
    for (const [key, value] of Object.entries(auth)) {
      if (key !== 'type' && value !== undefined) fields[names[key] || key] = value
    }
  }
  return {
    type,
    [type]: Object.entries(fields)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => ({
        key,
        value,
        type: typeof value === 'boolean' ? 'boolean' : typeof value === 'object' ? 'any' : 'string'
      }))
  }
}

function runtimeAuthToPostman(extension: RuntimeAuthentication, base?: any): any {
  const attributes = new Map<string, any>()
  if (base?.type === extension.type) {
    for (const attribute of base[extension.type] || []) attributes.set(attribute.key, attribute)
  }
  for (const [key, value] of Object.entries(extension.parameters)) {
    attributes.set(key, {
      key,
      value,
      type: typeof value === 'boolean' ? 'boolean' : typeof value === 'object' ? 'any' : 'string'
    })
  }
  return { type: extension.type, [extension.type]: Array.from(attributes.values()) }
}

function toPostmanRequest(http: any): any {
  const url: any = new Url(http.url || '').toJSON()
  const consumed = { query: new Set<number>(), variable: new Set<number>() }
  for (const param of http.params || []) {
    const target: 'variable' | 'query' = param.type === 'path' ? 'variable' : 'query'
    url[target] ||= []
    const index = url[target].findIndex(
      (p: any, i: number) => p.key === param.name && !consumed[target].has(i)
    )
    const existing = index >= 0 ? url[target][index] : undefined
    if (existing) {
      existing.value = param.value
      existing.disabled = param.disabled
      if (param.description) existing.description = postmanDescription(param.description)
      consumed[target].add(index)
    } else {
      url[target].push({
        key: param.name,
        value: param.value,
        disabled: param.disabled,
        ...(param.description ? { description: postmanDescription(param.description) } : {})
      })
      consumed[target].add(url[target].length - 1)
    }
  }
  const request: any = {
    method: http.method,
    url,
    header: (http.headers || []).map((h: any) => ({
      key: h.name,
      value: h.value,
      disabled: h.disabled,
      ...(h.description ? { description: postmanDescription(h.description) } : {})
    }))
  }
  const auth = authToPostman(http.auth)
  if (auth) request.auth = auth
  const body = Array.isArray(http.body)
    ? (http.body.find((v: any) => v.selected) || http.body[0])?.body
    : http.body
  if (body && ['json', 'text', 'xml', 'sparql'].includes(body.type)) {
    request.body = {
      mode: 'raw',
      raw: body.type === 'json' ? postmanJsonTemplate(body.data) : body.data,
      options: { raw: { language: body.type === 'text' ? 'text' : body.type } }
    }
  } else if (body?.type === 'form-urlencoded') {
    request.body = {
      mode: 'urlencoded',
      urlencoded: body.data.map((v: any) => ({ key: v.name, value: v.value, disabled: v.disabled }))
    }
  } else if (body?.type === 'multipart-form') {
    request.body = {
      mode: 'formdata',
      formdata: body.data.map((v: any) => ({
        key: v.name,
        [v.type === 'file' ? 'src' : 'value']: v.value,
        type: v.type,
        disabled: v.disabled
      }))
    }
  } else if (body?.type === 'file') {
    const file = body.data.find((v: any) => v.selected) || body.data[0]
    if (!file) throw new Error('File body has no file')
    request.body = { mode: 'file', file: { src: file.filePath } }
  } else if (body) throw new Error('Unsupported request body type: ' + body.type)
  return request
}

function toPostmanResponse(example: any, http: any, name: string): any {
  const response = example.response || {}
  const body = response.body
  return {
    name,
    originalRequest: toPostmanRequest({
      method: http.method,
      url: http.url,
      ...example.request
    }),
    // Default responses have no status code.
    ...(response.status
      ? { status: response.statusText || STATUS_CODES[response.status], code: response.status }
      : {}),
    _postman_previewlanguage: body?.type || 'text',
    header: (response.headers || []).map((h: any) => ({ key: h.name, value: h.value })),
    cookie: [],
    ...(body?.data ? { body: body.data } : {})
  }
}

export class PostmanPlugin implements OutputPlugin {
  export(input: PortmanCollection, options: ExportOptions): ExportResult {
    const report = newReport(input)
    const byPath = new Map(Object.values(input.operations).map(op => [op.itemPath.join('/'), op]))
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
          if (
            a.expression === 'res.status' &&
            a.operator === 'eq' &&
            Number.isFinite(Number(a.value))
          ) {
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
        for (const script of item.runtime?.scripts || []) {
          report.issues.push({
            severity: 'warning',
            capability: 'custom-script',
            requestId: op.requestId,
            message: 'OpenCollection script requires runtime translation'
          })
          if (
            script.type === 'before-request' ||
            script.type === 'tests' ||
            script.type === 'after-response'
          ) {
            // Native OpenCollection scripts are intended for Bruno.
            // User scripts are reported as runtime-specific and are never translated automatically.
          }
        }
        const scripts = renderScripts(op, 'postman', options, report)
        const event = scripts.map(s => ({
          listen: s.phase === 'before-request' ? 'prerequest' : 'test',
          script: { type: 'text/javascript', exec: s.code.split('\n') }
        }))
        if (item.docs || item.info?.description)
          request.description = item.docs || item.info?.description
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
      })
    // Work on a copy because translating native assertions may add entries.
    const copy = clone(input)
    copy.collection = aliasRequestServers(input)
    const copyByPath = new Map(
      Object.values(copy.operations).map(op => [op.itemPath.join('/'), op])
    )
    byPath.clear()
    copyByPath.forEach((op, key) => byPath.set(key, op))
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

export class OpenCollectionPlugin implements OutputPlugin {
  export(input: PortmanCollection, options: ExportOptions): ExportResult {
    const report = newReport(input)
    const collection = clone(input.collection)
    collection.bundled = options.layout !== 'directory'
    if (input.metadata.runtimeAuth) {
      report.issues.push({
        severity: 'error',
        capability: 'authentication',
        message: 'Collection authentication requires Postman-specific settings'
      })
    }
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
      if (op.disableAuth && collection.request?.auth) {
        report.issues.push({
          severity: 'error',
          capability: 'authentication',
          requestId: op.requestId,
          message: 'Cannot disable inherited authentication in OpenCollection'
        })
      }
      // Bruno's declarative assertion reporter uses the expression as its title.
      // Render generated checks as named tests to preserve Portman's report titles.
      const scripts = renderScripts(op, 'bruno', options, report)
      if (scripts.length) {
        item.runtime ||= {}
        item.runtime.scripts ||= []
        item.runtime.scripts.push(...scripts.map(s => ({ type: s.phase, code: s.code })))
      }
    }
    for (const script of input.metadata.globalScripts || []) {
      if (script.runtime === 'bruno') {
        collection.request ||= {}
        collection.request.scripts ||= []
        collection.request.scripts.push({ type: script.phase, code: script.code })
      } else {
        report.issues.push({
          severity: 'warning',
          capability: 'custom-script',
          message: 'Custom collection script cannot run in Bruno'
        })
      }
    }
    const output = replaceOutput(collection, input)
    validateOpenCollection(output)
    finish(report)
    return { data: output, report }
  }
}

function safeName(name: string): string {
  // oxlint-disable-next-line eslint/no-control-regex
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '_') || 'request'
}

export function writeOpenCollection(
  collection: OpenCollection,
  destination: string,
  layout: 'bundled' | 'directory'
): void {
  if (layout === 'bundled') {
    fs.outputFileSync(destination, YAML.stringify({ ...collection, bundled: true }))
    return
  }
  if (fs.existsSync(destination) && fs.readdirSync(destination).length)
    throw new Error('OpenCollection output directory must be empty: ' + destination)
  fs.ensureDirSync(destination)
  const { items, ...root } = clone(collection)
  const environments = root.config?.environments || []
  if (root.config) delete root.config.environments
  for (const environment of environments) {
    fs.outputFileSync(
      path.join(destination, 'environments', safeName(environment.name) + '.yml'),
      YAML.stringify(environment)
    )
  }
  fs.outputFileSync(
    path.join(destination, 'opencollection.yml'),
    YAML.stringify({ ...root, bundled: false })
  )
  const writeItems = (entries: any[] = [], dir: string): void => {
    const used = new Set(['folder', 'opencollection'])
    for (const entry of entries) {
      const base = safeName(entry.info?.name || 'request')
      let name = base,
        index = 1
      while (used.has(name.toLowerCase())) name = base + '_' + index++
      used.add(name.toLowerCase())
      if (entry.items) {
        const folder = path.join(dir, name)
        const { items: nested, ...settings } = entry
        fs.outputFileSync(path.join(folder, 'folder.yml'), YAML.stringify(settings))
        writeItems(nested, folder)
      } else fs.outputFileSync(path.join(dir, name + '.yml'), YAML.stringify(entry))
    }
  }
  writeItems(items, destination)
}
