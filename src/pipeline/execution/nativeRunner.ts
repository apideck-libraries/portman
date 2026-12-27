import { get } from 'lodash'
import { rawJsonTemplate } from '../utils/jsonTemplates'
import {
  replacePathParameter,
  sourcePathTemplate,
  unresolvedPathParameter
} from '../utils/pathParameters'
import { orderedReplacements, replaceValues } from '../core/replacements'
import { clone, PortmanCollection, PortmanOperation, VariableAssignment } from '../core/model'
import { AssertionResult, evaluateAssertion, NativeResponse } from './nativeAssertions'
import { describeExecutionFailure, describeNetworkFailure } from './errorDetails'
import {
  bodyContentType,
  effectiveAuth,
  selectedBody,
  variableValueString
} from '../utils/requestParts'

export interface NativeRunOptions {
  environment?: string
  variables?: Record<string, string>
  timeoutMs?: number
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

function interpolate(value: string, variables: Record<string, string>): string {
  let result = String(value)
  for (let i = 0; i < 10; i++) {
    if (!/\{\{[^{}]+\}\}/.test(result)) return result
    result = result.replace(/\{\{([^{}]+)\}\}/g, (_match, name: string) => {
      if (!Object.prototype.hasOwnProperty.call(variables, name))
        throw new ExecutionError('Unresolved variable: ' + name)
      return variables[name]
    })
  }
  if (/\{\{[^{}]+\}\}/.test(result)) throw new ExecutionError('Variable interpolation cycle')
  return result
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
  let address = interpolate(sourcePathTemplate(http.url || '', op.source?.path), variables)
  for (const param of http.params || []) {
    if (param.type !== 'path' || param.disabled) continue
    const value = encodeURIComponent(interpolate(param.value, variables))
    const placeholder = '{' + param.name + '}'
    address = address.includes(placeholder)
      ? address.split(placeholder).join(value)
      : replacePathParameter(address, param.name, value)
  }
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
  const headers = new Headers()
  for (const header of [...(defaults.headers || []), ...(http.headers || [])]) {
    const key = interpolate(header.name, variables)
    if (header.disabled) headers.delete(key)
    else headers.set(key, interpolate(header.value, variables))
  }
  const auth = effectiveAuth(http.auth, defaults.auth, op.disableAuth)
  if (auth && auth !== 'inherit') {
    if (auth.type === 'bearer')
      headers.set('Authorization', 'Bearer ' + interpolate(auth.token || '', variables))
    else if (auth.type === 'basic') {
      const credentials =
        interpolate(auth.username || '', variables) +
        ':' +
        interpolate(auth.password || '', variables)
      headers.set('Authorization', 'Basic ' + Buffer.from(credentials).toString('base64'))
    } else if (auth.type === 'apikey' && auth.key) {
      const key = interpolate(auth.key, variables)
      const value = interpolate(auth.value || '', variables)
      if (auth.placement === 'query') url.searchParams.set(key, value)
      else headers.set(key, value)
    } else throw new ExecutionError('Unsupported native authentication: ' + auth.type)
  }
  const bodySpec = selectedBody(http.body)
  let body: string | undefined
  let requestBody: unknown
  if (bodySpec && ['json', 'text', 'xml', 'sparql'].includes(bodySpec.type)) {
    const template = bodySpec.type === 'json' ? rawJsonTemplate(bodySpec.data) : bodySpec.data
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
  timeoutMs: number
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
    const text = await response.text()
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
): string | undefined {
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
  if (value === undefined) return undefined
  return typeof value === 'string' ? value : JSON.stringify(value)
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
  envVariables: Record<string, string>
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
      collection.metadata.globalScripts?.length ||
      collection.collection.request?.scripts?.length
    )
      throw new ExecutionError(blocked || 'Collection scripts are unsupported')
    if (collection.collection.request?.actions?.length || item.runtime?.actions?.length)
      throw new ExecutionError('OpenCollection actions are unsupported')
    if (op.scripts.length || item.runtime?.scripts?.length)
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
    const nativeAssertions = (item.runtime?.assertions || []).filter((a: any) => !a.disabled)
    if (
      nativeAssertions.some(
        (a: any) =>
          a.expression !== 'res.status' || a.operator !== 'eq' || !/^\d+$/.test(a.value || '')
      )
    )
      throw new ExecutionError('Unsupported OpenCollection assertion')
    const spec = requestSpec(item, op, defaults, variables, options.followRedirects)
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
      if (value !== undefined) globalVariables[assignment.name] = value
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
        envVariables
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
