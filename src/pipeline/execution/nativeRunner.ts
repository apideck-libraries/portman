import { get } from 'lodash'
import { preparePathParameters, unresolvedPathParameter } from '../utils/pathParameters'
import { orderedReplacements, replaceValues } from '../core/replacements'
import { clone, PortmanCollection, PortmanOperation, VariableAssignment } from '../core/model'
import { AssertionResult, evaluateAssertion, NativeResponse } from './nativeAssertions'
import { describeExecutionFailure, describeNetworkFailure } from './errorDetails'
import { runNativeScript } from './nativeScript'
import type { NativeScriptRequest, ScriptPatch } from './nativeScript'
import {
  bodyContentType,
  prepareAuthentication,
  prepareHeaders,
  textBody,
  effectiveAuth,
  selectedBody,
  variableValueString
} from '../utils/requestParts'

export interface NativeRunOptions {
  environment?: string
  variables?: Record<string, string>
  timeoutMs?: number
  scriptTimeoutMs?: number
  followRedirects?: boolean
  fetch?: typeof fetch
  onRequestStart?: (request: Pick<NativeRequestResult, 'requestId' | 'name' | 'method'>) => void
  onRequestComplete?: (request: NativeRequestResult) => void
}

export interface NativeRequestResult {
  requestId: string
  name: string
  method: string
  folderPath?: string[]
  outcome: 'passed' | 'failed' | 'error'
  elapsedMs: number
  status?: number
  assertions: AssertionResult[]
  error?: string
  scriptLogs?: string[]
}

export interface NativeRunReport {
  collection: string
  summary: {
    requests: number
    passed: number
    failed: number
    assertions: number
    failedAssertions: number
    notRunAssertions: number
  }
  requests: NativeRequestResult[]
}

class ExecutionError extends Error {
  constructor(message: string) {
    super(message)
    Object.setPrototypeOf(this, ExecutionError.prototype)
  }
}

function addVariables(target: Record<string, string>, variables: any[] = []): void {
  for (const variable of variables) {
    if (variable.disabled || !variable.name) continue
    if (variable.secret) continue
    target[variable.name] = variableValueString(variable.value)
  }
}

function interpolate(
  value: string,
  variables: Record<string, string>,
  allowMissing = false
): string {
  let result = String(value)
  for (let i = 0; i < 10; i++) {
    if (!/\{\{[^{}]+\}\}/.test(result)) return result
    result = result.replace(/\{\{([^{}]+)\}\}/g, (_match, name: string) => {
      if (!Object.prototype.hasOwnProperty.call(variables, name)) {
        if (allowMissing) return '{{' + name + '}}'
        throw new ExecutionError('Unresolved variable: ' + name)
      }
      return variables[name]
    })
  }
  if (allowMissing) return result
  if (/\{\{[^{}]+\}\}/.test(result)) throw new ExecutionError('Variable interpolation cycle')
  return result
}

function scriptValue(value: unknown): string {
  return typeof value === 'string' ? value : (JSON.stringify(value) ?? '')
}

function addTypedVariables(target: Record<string, unknown>, variables: any[] = []): void {
  for (const variable of variables) {
    if (variable.disabled || variable.secret || !variable.name) continue
    let value = variable.value
    if (Array.isArray(value)) value = (value.find(v => v.selected) || value[0])?.value
    if (value && typeof value === 'object' && 'data' in value) {
      if (['number', 'boolean', 'object', 'null'].includes(value.type)) {
        try {
          value = JSON.parse(String(value.data))
        } catch {
          value = value.data
        }
      } else value = value.data
    }
    target[variable.name] = value
  }
}

function scriptRequest(
  item: any,
  op: PortmanOperation,
  defaults: any,
  variables: Record<string, string>
): NativeScriptRequest {
  const http = item.http
  const loose = (value: string) => interpolate(value, variables, true)
  const headers: Record<string, string> = Object.create(null)
  for (const [name, header] of prepareHeaders(
    [...(defaults.headers || []), ...(http.headers || [])],
    loose
  ))
    headers[name] = header.value
  const auth = prepareAuthentication(
    effectiveAuth(http.auth, defaults.auth, op.disableAuth),
    loose,
    true
  )
  if (auth.header) headers[auth.header.name.toLowerCase()] = auth.header.value
  const address = preparePathParameters(
    http.url || '',
    http.params || [],
    op.source?.path,
    loose,
    encodeURIComponent
  )
  const hashIndex = address.indexOf('#')
  const hash = hashIndex < 0 ? '' : address.slice(hashIndex)
  const withoutHash = hashIndex < 0 ? address : address.slice(0, hashIndex)
  const queryIndex = withoutHash.indexOf('?')
  const base = queryIndex < 0 ? withoutHash : withoutHash.slice(0, queryIndex)
  const query = new URLSearchParams(queryIndex < 0 ? '' : withoutHash.slice(queryIndex + 1))
  const seen = new Set<string>()
  for (const param of http.params || []) {
    if (param.type !== 'query') continue
    const name = loose(param.name)
    if (!seen.has(name)) {
      query.delete(name)
      seen.add(name)
    }
    if (!param.disabled) query.append(name, loose(param.value))
  }
  if (auth.query) query.set(auth.query.name, auth.query.value)
  // Keep unresolved Portman templates readable in the script's request view.
  const queryText = query
    .toString()
    .replace(/%7B%7B/gi, '{{')
    .replace(/%7D%7D/gi, '}}')
  const body = selectedBody(http.body)
  return {
    url: base + (queryText ? '?' + queryText : '') + hash,
    method: String(http.method || 'GET').toUpperCase(),
    headers,
    ...(body ? { body: body.data } : {})
  }
}

function applyScriptPatches(
  spec: ReturnType<typeof requestSpec>,
  patches: ScriptPatch[],
  variables: Record<string, string>
): void {
  const headers = new Headers(spec.init.headers)
  for (const patch of patches) {
    if (patch.kind === 'header') {
      if (patch.value === null) headers.delete(patch.name)
      else headers.set(patch.name, interpolate(patch.value, variables))
    } else if (patch.kind === 'url') {
      const url = new URL(interpolate(patch.value, variables))
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
        throw new ExecutionError('Request URL must use HTTP or HTTPS without embedded credentials')
      spec.url = url
    } else if (patch.kind === 'method') {
      spec.init.method = patch.value.toUpperCase()
    } else if (patch.kind === 'body') {
      spec.init.body =
        typeof patch.value === 'string'
          ? interpolate(patch.value, variables)
          : interpolate(JSON.stringify(patch.value) ?? '', variables)
      try {
        spec.body = JSON.parse(String(spec.init.body))
      } catch {
        spec.body = spec.init.body
      }
      if (typeof patch.value !== 'string' && !headers.has('content-type'))
        headers.set('content-type', 'application/json')
    }
  }
  if (spec.init.body !== undefined && ['GET', 'HEAD'].includes(spec.init.method || ''))
    throw new ExecutionError('GET and HEAD requests cannot have a body in the native runner')
  spec.init.headers = headers
}

// Remove superseded templates before interpolation. A script may supply a
// header or body whose original template references an unset variable.
function prepareScriptOverrides(
  item: any,
  op: PortmanOperation,
  defaults: any,
  patches: ScriptPatch[]
) {
  const http = { ...item.http }
  const headers = new Set(patches.filter(p => p.kind === 'header').map(p => p.name.toLowerCase()))
  const withoutPatched = (entries: any[] = []) =>
    entries.filter(entry => !headers.has(String(entry.name).toLowerCase()))
  http.headers = withoutPatched(http.headers)
  const nextDefaults = { ...defaults, headers: withoutPatched(defaults.headers) }
  const auth = effectiveAuth(http.auth, defaults.auth, op.disableAuth)
  const authHeader =
    auth && auth !== 'inherit'
      ? auth.type === 'basic' || auth.type === 'bearer'
        ? 'authorization'
        : auth.type === 'apikey' && auth.placement !== 'query'
          ? auth.key?.toLowerCase()
          : undefined
      : undefined
  const replacesUrl = patches.some(p => p.kind === 'url')
  const nextOp =
    (authHeader && headers.has(authHeader)) ||
    (replacesUrl &&
      auth &&
      auth !== 'inherit' &&
      auth.type === 'apikey' &&
      auth.placement === 'query')
      ? { ...op, disableAuth: true }
      : op
  for (const patch of patches) {
    if (patch.kind === 'url') {
      http.url = patch.value
      http.params = (http.params || []).filter(param => param.type !== 'query')
    }
    if (patch.kind === 'method') http.method = patch.value
    if (patch.kind === 'body') http.body = undefined
  }
  return { item: { ...item, http }, op: nextOp, defaults: nextDefaults }
}

async function sendScriptRequest(
  request: NativeScriptRequest,
  values: Record<string, unknown>,
  fetcher: typeof fetch,
  signal: AbortSignal,
  timeoutMs: number
) {
  if (!request || typeof request.url !== 'string')
    throw new ExecutionError('Script request requires a URL')
  const variables: Record<string, string> = Object.create(null)
  for (const [name, value] of Object.entries(values || {})) variables[name] = scriptValue(value)
  const url = new URL(interpolate(request.url, variables))
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw new ExecutionError('Script request must use HTTP or HTTPS without embedded credentials')
  const method = String(request.method || 'GET').toUpperCase()
  const headers = new Headers()
  for (const [name, value] of Object.entries(request.headers || {}))
    headers.set(interpolate(name, variables), interpolate(String(value), variables))
  const body =
    request.body === undefined
      ? undefined
      : typeof request.body === 'string'
        ? interpolate(request.body, variables)
        : interpolate(JSON.stringify(request.body), variables)
  if (body !== undefined && ['GET', 'HEAD'].includes(method))
    throw new ExecutionError('GET and HEAD requests cannot have a body in the native runner')
  if (body !== undefined && typeof request.body !== 'string' && !headers.has('content-type'))
    headers.set('content-type', 'application/json')
  const scopedFetch: typeof fetch = (input, init) =>
    fetcher(input, {
      ...init,
      signal: AbortSignal.any([signal, ...(init?.signal ? [init.signal] : [])])
    })
  const response = await sendRequest(
    {
      url,
      init: { method, headers, body, redirect: 'manual' },
      body: request.body,
      followRedirects: false,
      maxRedirects: 0
    },
    scopedFetch,
    timeoutMs,
    1024 * 1024
  )
  return { status: response.status, headers: response.headers, text: response.text }
}

function requestSpec(
  item: any,
  op: PortmanOperation,
  defaults: any,
  variables: Record<string, string>,
  followRedirects = false
): {
  url: URL
  init: RequestInit
  body: unknown
  timeoutMs?: number
  followRedirects: boolean
  maxRedirects: number
} {
  const http = item.http
  const method = op.source?.additional
    ? String(http.method || op.source.method)
    : String(http.method || 'GET').toUpperCase()
  const address = preparePathParameters(
    http.url || '',
    http.params || [],
    op.source?.path,
    value => interpolate(value, variables),
    encodeURIComponent
  )
  const unresolved = unresolvedPathParameter(
    address,
    (http.params || []).filter(param => param.type === 'path').map(param => param.name),
    op.source?.path
  )
  if (unresolved) throw new ExecutionError('Unresolved path parameter: ' + unresolved)
  let url: URL
  try {
    url = new URL(address)
  } catch {
    throw new ExecutionError('Request URL must be an absolute HTTP or HTTPS URL')
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw new ExecutionError('Request URL must use HTTP or HTTPS without embedded credentials')
  const seenQuery = new Set<string>()
  for (const param of http.params || []) {
    if (param.type !== 'query') continue
    const key = interpolate(param.name, variables)
    if (!seenQuery.has(key)) {
      url.searchParams.delete(key)
      seenQuery.add(key)
    }
    if (!param.disabled) url.searchParams.append(key, interpolate(param.value, variables))
  }
  const preparedHeaders = prepareHeaders(
    [...(defaults.headers || []), ...(http.headers || [])],
    value => interpolate(value, variables)
  )
  const headers = new Headers(
    Array.from(preparedHeaders.values(), h => [h.name, h.value] as [string, string])
  )
  const auth = prepareAuthentication(
    effectiveAuth(http.auth, defaults.auth, op.disableAuth),
    value => interpolate(value, variables),
    true
  )
  if (auth.unsupported)
    throw new ExecutionError('Unsupported native authentication: ' + auth.unsupported)
  if (auth.header) headers.set(auth.header.name, auth.header.value)
  if (auth.query) url.searchParams.set(auth.query.name, auth.query.value)
  const bodySpec = selectedBody(http.body)
  let body: string | undefined
  let requestBody: unknown
  if (bodySpec && ['json', 'text', 'xml', 'sparql'].includes(bodySpec.type)) {
    const template = textBody(bodySpec.type, bodySpec.data)
    body = interpolate(template, variables)
    try {
      requestBody = JSON.parse(body)
    } catch {
      requestBody = body
    }
    if (!headers.has('content-type')) headers.set('Content-Type', bodyContentType(bodySpec.type)!)
  } else if (bodySpec?.type === 'form-urlencoded') {
    const form = new URLSearchParams()
    for (const entry of bodySpec.data)
      if (!entry.disabled)
        form.append(interpolate(entry.name, variables), interpolate(entry.value, variables))
    body = form.toString()
    requestBody = Object.fromEntries(form)
    if (!headers.has('content-type')) headers.set('Content-Type', bodyContentType(bodySpec.type)!)
  } else if (bodySpec) throw new ExecutionError('Unsupported native request body: ' + bodySpec.type)
  if (body !== undefined && ['GET', 'HEAD'].includes(method))
    throw new ExecutionError('GET and HEAD requests cannot have a body in the native runner')
  const settings = { ...(defaults.settings?.http || {}), ...(item.settings || {}) }
  const allowed = new Set([
    'encodeUrl',
    'timeout',
    'followRedirects',
    'maxRedirects',
    'forwardAuthorizationHeader',
    'httpVersion'
  ])
  if (
    Object.keys(settings).some(key => !allowed.has(key) && settings[key] !== undefined) ||
    settings.encodeUrl === false ||
    (settings.httpVersion && !['auto', 'inherit'].includes(settings.httpVersion)) ||
    settings.forwardAuthorizationHeader === true
  )
    throw new ExecutionError('Unsupported native request settings')
  return {
    url,
    init: { method, headers, body, redirect: 'manual' },
    body: requestBody,
    timeoutMs:
      typeof settings.timeout === 'number' && settings.timeout > 0 ? settings.timeout : undefined,
    followRedirects:
      typeof settings.followRedirects === 'boolean' ? settings.followRedirects : followRedirects,
    maxRedirects: typeof settings.maxRedirects === 'number' ? settings.maxRedirects : 5
  }
}

async function sendRequest(
  spec: ReturnType<typeof requestSpec>,
  fetcher: typeof fetch,
  timeoutMs: number,
  maxResponseBytes?: number
): Promise<NativeResponse> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const start = Date.now()
  let url = spec.url
  let init = { ...spec.init, signal: controller.signal }
  try {
    let response: Response
    for (let count = 0; ; count++) {
      response = await fetcher(url, init)
      const location = response.headers.get('location')
      if (
        !spec.followRedirects ||
        !location ||
        ![301, 302, 303, 307, 308].includes(response.status)
      )
        break
      if (count >= spec.maxRedirects) throw new ExecutionError('Maximum redirects exceeded')
      const next = new URL(location, url)
      if (!['http:', 'https:'].includes(next.protocol) || next.username || next.password)
        throw new ExecutionError('Unsupported redirect URL')
      const headers = new Headers(init.headers)
      if (next.origin !== url.origin)
        throw new ExecutionError('Cross-origin redirects are unsupported')
      if (
        (response.status === 303 && init.method !== 'HEAD') ||
        ([301, 302].includes(response.status) && init.method === 'POST')
      ) {
        init = { ...init, method: 'GET', body: undefined }
        headers.delete('content-type')
      }
      init.headers = headers
      await response.body?.cancel()
      url = next
    }
    let text: string
    if (maxResponseBytes && response.body) {
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let size = 0
      text = ''
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) break
        size += chunk.value.byteLength
        if (size > maxResponseBytes) {
          await reader.cancel()
          throw new ExecutionError('Native script HTTP response exceeds size limit')
        }
        text += decoder.decode(chunk.value, { stream: true })
      }
      text += decoder.decode()
    } else text = await response.text()
    let body: unknown
    try {
      body = JSON.parse(text)
    } catch {
      body = undefined
    }
    const headers: Record<string, string> = {}
    response.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value
    })
    return { status: response.status, elapsedMs: Date.now() - start, headers, text, body }
  } catch (error) {
    if (error instanceof ExecutionError) throw error
    throw new ExecutionError(
      controller.signal.aborted ? 'Request timed out' : describeNetworkFailure(error)
    )
  } finally {
    clearTimeout(timer)
  }
}

function assignVariable(
  assignment: VariableAssignment,
  response: NativeResponse,
  requestBody: unknown
): unknown {
  let value: unknown
  if (assignment.source === 'value') value = assignment.value
  else if (assignment.source === 'response.header')
    value = response.headers[(assignment.path || '').toLowerCase()]
  else {
    const source =
      assignment.source === 'response.body'
        ? response.body === undefined
          ? {}
          : response.body
        : requestBody
    value = assignment.path && assignment.path !== '.' ? get(source, assignment.path) : source
  }
  return value
}

function openCollectionAssertionName(assertion: any): string {
  return typeof assertion.description === 'string' ? assertion.description : 'HTTP status'
}

async function runNativeRequest(
  item: any,
  op: PortmanOperation,
  defaults: any,
  blocked: string,
  folderPath: string[],
  collection: PortmanCollection,
  options: NativeRunOptions,
  globalVariables: Record<string, string>,
  envVariables: Record<string, string>,
  assignedVariables: Record<string, string>,
  scriptVariables: Record<string, unknown>,
  removedVariables: Set<string>
): Promise<NativeRequestResult> {
  const result: NativeRequestResult = {
    requestId: op.requestId,
    name: item.info?.name || op.requestId,
    method: item.http?.method || '',
    ...(folderPath.length ? { folderPath: [...folderPath] } : {}),
    outcome: 'error',
    elapsedMs: 0,
    assertions: []
  }
  options.onRequestStart?.({
    requestId: result.requestId,
    name: result.name,
    method: result.method
  })
  const started = Date.now()
  try {
    if (
      blocked ||
      collection.metadata.globalScripts?.some(
        script => script.runtime !== 'portman' || script.phase !== 'before-request'
      ) ||
      collection.collection.request?.scripts?.length
    )
      throw new ExecutionError(blocked || 'Collection scripts are unsupported')
    if (collection.collection.request?.actions?.length || item.runtime?.actions?.length)
      throw new ExecutionError('OpenCollection actions are unsupported')
    if (
      op.scripts.some(
        script => script.runtime !== 'portman' || script.phase !== 'before-request'
      ) ||
      item.runtime?.scripts?.length
    )
      throw new ExecutionError('Runtime scripts are unsupported')
    if (collection.metadata.runtimeAuth || op.runtimeAuth)
      throw new ExecutionError('Runtime authentication is unsupported')
    if (collection.metadata.issues?.some(issue => issue.severity === 'error'))
      throw new ExecutionError('Collection has unresolved compatibility errors')
    if (!item.http) throw new ExecutionError('Only HTTP requests are supported')
    const variables: Record<string, string> = Object.assign(
      Object.create(null),
      globalVariables,
      envVariables
    )
    addVariables(variables, defaults.variables)
    addVariables(variables, item.runtime?.variables)
    Object.assign(variables, options.variables || {})
    Object.assign(variables, assignedVariables)
    for (const [name, value] of Object.entries(scriptVariables))
      variables[name] = scriptValue(value)
    for (const name of removedVariables) delete variables[name]
    const scripts = [
      ...(collection.metadata.globalScripts || []).filter(script => script.runtime === 'portman'),
      ...op.scripts.filter(script => script.runtime === 'portman')
    ]
    const patches: ScriptPatch[] = []
    if (scripts.length) {
      const typed: Record<string, unknown> = Object.create(null)
      addTypedVariables(typed, collection.collection.request?.variables)
      Object.assign(typed, envVariables)
      addTypedVariables(typed, defaults.variables)
      addTypedVariables(typed, item.runtime?.variables)
      Object.assign(typed, options.variables || {}, assignedVariables, scriptVariables)
      for (const name of removedVariables) delete typed[name]
      const request = scriptRequest(item, op, defaults, variables)
      const controller = new AbortController()
      try {
        for (const script of scripts) {
          const output = await runNativeScript(
            script,
            {
              variables: typed,
              environment: envVariables,
              request
            },
            (input, values) =>
              sendScriptRequest(
                input,
                values,
                options.fetch || fetch,
                controller.signal,
                options.timeoutMs || 30000
              ),
            options.scriptTimeoutMs
          )
          for (const name of output.removed) {
            delete variables[name]
            delete typed[name]
            delete scriptVariables[name]
            delete assignedVariables[name]
            removedVariables.add(name)
          }
          for (const [name, value] of Object.entries(output.changes)) {
            variables[name] = scriptValue(value)
            typed[name] = value
            scriptVariables[name] = value
            removedVariables.delete(name)
          }
          for (const patch of output.patches) {
            patches.push(patch)
            if (patch.kind === 'header') {
              if (patch.value === null) delete request.headers[patch.name]
              else request.headers[patch.name] = patch.value
            } else if (patch.kind === 'url') request.url = patch.value
            else if (patch.kind === 'method') request.method = patch.value
            else if (patch.kind === 'body') request.body = patch.value
          }
          if (output.logs.length) (result.scriptLogs ||= []).push(...output.logs)
        }
      } catch (error) {
        throw new ExecutionError(
          error instanceof Error ? error.message : 'Native pre-request script failed'
        )
      } finally {
        controller.abort()
      }
    }
    const nativeAssertions = (item.runtime?.assertions || []).filter((a: any) => !a.disabled)
    if (
      nativeAssertions.some(
        (a: any) =>
          a.expression !== 'res.status' || a.operator !== 'eq' || !/^\d+$/.test(a.value || '')
      )
    )
      throw new ExecutionError('Unsupported OpenCollection assertion')
    const prepared = patches.length
      ? prepareScriptOverrides(item, op, defaults, patches)
      : { item, op, defaults }
    const spec = requestSpec(
      prepared.item,
      prepared.op,
      prepared.defaults,
      variables,
      options.followRedirects
    )
    if (patches.length) applyScriptPatches(spec, patches, variables)
    const response = await sendRequest(
      spec,
      options.fetch || fetch,
      spec.timeoutMs || options.timeoutMs || 30000
    )
    result.status = response.status
    result.elapsedMs = response.elapsedMs
    result.assertions = op.assertions
      .map(assertion => evaluateAssertion(assertion, response, variables))
      .filter(assertion => !assertion.skipped)
    for (const assertion of nativeAssertions) {
      const passed = response.status === Number(assertion.value)
      result.assertions.push({
        name: openCollectionAssertionName(assertion),
        passed,
        ...(passed
          ? {}
          : { error: 'Expected status ' + assertion.value + ', received ' + response.status })
      })
    }
    for (const assignment of op.variableAssignments) {
      const value = assignVariable(assignment, response, spec.body)
      if (value !== undefined) {
        assignedVariables[assignment.name] = scriptValue(value)
        scriptVariables[assignment.name] = value
        removedVariables.delete(assignment.name)
      }
    }
    result.outcome = result.assertions.some(assertion => !assertion.passed) ? 'failed' : 'passed'
  } catch (error) {
    result.error = error instanceof ExecutionError ? error.message : describeExecutionFailure(error)
    result.elapsedMs = Date.now() - started
    if (result.status === undefined) {
      // Preserve the planned checks when no response is available. These
      // checks were never evaluated and must not count as passed or failed.
      result.assertions = [
        ...op.assertions.map(assertion => ({ name: assertion.name, passed: false, notRun: true })),
        ...(item.runtime?.assertions || [])
          .filter((assertion: any) => !assertion.disabled)
          .map((assertion: any) => ({
            name: openCollectionAssertionName(assertion),
            passed: false,
            notRun: true
          }))
      ]
    }
  }
  options.onRequestComplete?.({
    ...result,
    ...(result.folderPath ? { folderPath: [...result.folderPath] } : {}),
    assertions: result.assertions.map(a => ({ ...a }))
  })
  return result
}

export async function executePortmanCollection(
  collection: PortmanCollection,
  options: NativeRunOptions = {}
): Promise<NativeRunReport> {
  collection = clone(collection)
  const rules = orderedReplacements(collection)
  collection.collection = replaceValues(collection.collection, rules)
  collection.operations = replaceValues(collection.operations, rules)
  const environments = collection.collection.config?.environments || []
  const environment = options.environment
    ? environments.find(env => env.name === options.environment)
    : environments[0]
  if (options.environment && !environment)
    throw new Error('Unknown environment: ' + options.environment)
  if (
    options.timeoutMs !== undefined &&
    (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0)
  )
    throw new Error('timeoutMs must be a positive number')
  const globalVariables: Record<string, string> = Object.create(null)
  addVariables(globalVariables, collection.collection.request?.variables)
  const envVariables: Record<string, string> = Object.create(null)
  const assignedVariables: Record<string, string> = Object.create(null)
  const scriptVariables: Record<string, unknown> = Object.create(null)
  const removedVariables = new Set<string>()
  addVariables(envVariables, environment?.variables)
  const byPath = new Map(
    Object.values(collection.operations).map(op => [op.itemPath.join('/'), op])
  )
  const requests: NativeRequestResult[] = []
  const visit = async (
    items: any[] = [],
    parent: number[] = [],
    defaults: any = collection.collection.request || {},
    blocked = '',
    folderPath: string[] = []
  ): Promise<void> => {
    for (let index = 0; index < items.length; index++) {
      const item = items[index]
      const location = [...parent, index]
      if (item.items) {
        const folder = item.request || {}
        const folderBlocked =
          folder.scripts?.length || folder.actions?.length
            ? 'Folder scripts or actions are unsupported'
            : blocked
        await visit(
          item.items,
          location,
          {
            auth: folder.auth && folder.auth !== 'inherit' ? folder.auth : defaults.auth,
            headers: [...(defaults.headers || []), ...(folder.headers || [])],
            variables: [...(defaults.variables || []), ...(folder.variables || [])],
            settings: folder.settings || defaults.settings
          },
          folderBlocked,
          [...folderPath, item.info?.name || 'Folder']
        )
        continue
      }
      const op = byPath.get(location.join('/'))
      if (!op) continue
      const result = await runNativeRequest(
        item,
        op,
        defaults,
        blocked,
        folderPath,
        collection,
        options,
        globalVariables,
        envVariables,
        assignedVariables,
        scriptVariables,
        removedVariables
      )
      requests.push(result)
    }
  }
  await visit(collection.collection.items, [], { ...collection.collection.request, variables: [] })
  const assertions = requests.flatMap(request => request.assertions)
  return {
    collection: collection.metadata.name,
    summary: {
      requests: requests.length,
      passed: requests.filter(r => r.outcome === 'passed').length,
      failed: requests.filter(r => r.outcome !== 'passed').length,
      assertions: assertions.length,
      failedAssertions: assertions.filter(a => !a.passed && !a.notRun).length,
      notRunAssertions: assertions.filter(a => a.notRun).length
    },
    requests
  }
}
