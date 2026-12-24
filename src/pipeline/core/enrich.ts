import _ from 'lodash'
import fs from '../../utils/filesystem'
import type {
  PortmanConfig,
  ContractTestConfig,
  OverwriteRequestConfig,
  CollectionVariableConfig,
  VariationConfig
} from '../../types'
import { getRequestBodyExample, hasTpl, matchPath, matchWildcard, parseTpl } from '../../utils'
import { fuzzCases } from './fuzz'
import { advancedSecurity } from './security'
import { requestValue } from '../input/requestSchema'
import { parseJsonTemplate, rawJsonTemplate } from './jsonTemplates'
import {
  clone,
  stableId,
  requestAt,
  OpenApiDocument,
  PortmanCollection,
  PortmanOperation,
  PortmanAssertion,
  ValueCheck
} from './model'

type Selector = {
  requestId?: string
  requestIds?: string[]
  openApiOperation?: string
  openApiOperationId?: string
  openApiOperationIds?: string[]
  excludeForOperations?: string[]
}

function withAdditionalProperties(schema: any, allowed: boolean): any {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return schema
  const result = { ...schema }
  if (result.type === 'object' || (Array.isArray(result.type) && result.type.includes('object'))) {
    result.additionalProperties = allowed
  }
  for (const key of [
    'properties',
    'patternProperties',
    'definitions',
    '$defs',
    'dependentSchemas'
  ]) {
    if (result[key] && typeof result[key] === 'object') {
      result[key] = Object.fromEntries(
        Object.entries(result[key]).map(([name, child]) => [
          name,
          withAdditionalProperties(child, allowed)
        ])
      )
    }
  }
  for (const key of ['items', 'additionalProperties', 'contains', 'not', 'if', 'then', 'else']) {
    if (Array.isArray(result[key]))
      result[key] = result[key].map(child => withAdditionalProperties(child, allowed))
    else if (result[key] && typeof result[key] === 'object')
      result[key] = withAdditionalProperties(result[key], allowed)
  }
  for (const key of ['allOf', 'anyOf', 'oneOf', 'prefixItems']) {
    if (Array.isArray(result[key]))
      result[key] = result[key].map(child => withAdditionalProperties(child, allowed))
  }
  return result
}

function matches(op: PortmanOperation, selector: Selector): boolean {
  if (selector.requestId || selector.requestIds) {
    return selector.requestId === op.requestId || !!selector.requestIds?.includes(op.requestId)
  }
  const source = op.source
  if (!source) return false
  const ref = source.method + '::' + source.path
  if (selector.excludeForOperations?.some(x => x === ref || x === source.operationId)) return false
  if (selector.openApiOperation) {
    const [method, path] = selector.openApiOperation.split('::')
    return (
      !!path &&
      (method === '*' || method.toUpperCase() === source.method) &&
      matchPath(path, source.path)
    )
  }
  if (selector.openApiOperationId) return selector.openApiOperationId === source.operationId
  return !!source.operationId && !!selector.openApiOperationIds?.includes(source.operationId)
}

function responseFor(operation: any, setting: ContractTestConfig, document?: OpenApiDocument) {
  const responses = operation?.responses || {}
  const [code, media] = (setting.openApiResponse || '').split('::').map(part => part.trim())
  const entry = Object.entries(responses).find(([key]) =>
    code
      ? code === 'default'
        ? key === code
        : matchWildcard(key.toLowerCase(), code.toLowerCase())
      : /^2(?:\d\d|XX)$/i.test(key)
  )
  if (!entry) return undefined
  const response: any = entry[1]
  if (response.$ref)
    throw new Error('Dereference OpenAPI response references before enrichment: ' + response.$ref)
  const produces =
    operation.produces || (document as any)?.produces || Object.keys(response.examples || {})
  const content =
    response.content ||
    (response.schema
      ? Object.fromEntries(
          (produces.length ? produces : ['application/json']).map((media: string) => [
            media,
            { schema: response.schema }
          ])
        )
      : {})
  const types = Object.keys(content)
  const contentType = media ? types.find(t => matchWildcard(t, media)) : types[0]
  return {
    code: Number(entry[0]),
    response,
    contentType,
    content: contentType ? content[contentType] : undefined
  }
}

function applyMediaPreferences(
  result: PortmanCollection,
  op: PortmanOperation,
  setting: { openApiRequest?: string; openApiResponse?: string },
  document?: OpenApiDocument
): void {
  const http = requestAt(result.collection, op.itemPath).http!
  const operation: any =
    op.source && (document as any)?.paths?.[op.source.path]?.[op.source.method.toLowerCase()]
  const setHeader = (name: string, value: string) => {
    http.headers ||= []
    const header = http.headers.find(h => h.name.toLowerCase() === name.toLowerCase())
    if (header) {
      header.value = value
      delete header.disabled
    } else http.headers.push({ name, value })
  }
  if (setting.openApiRequest) {
    const content = operation?.requestBody?.content
    const media = Object.keys(content || {}).find(key =>
      matchWildcard(key, setting.openApiRequest!)
    )
    if (!media)
      throw new Error(
        'Requested OpenAPI request content type was not found: ' + setting.openApiRequest
      )
    setHeader('Content-Type', media)
    const example = getRequestBodyExample(operation.requestBody, media)
    if (example !== undefined) {
      let data = example
      if (media.includes('json')) {
        try {
          data = JSON.stringify(
            requestValue(JSON.parse(example), content[media]?.schema, document),
            null,
            2
          )
        } catch {
          /* Preserve non-JSON examples as supplied. */
        }
      }
      const body = {
        type: media.includes('json')
          ? ('json' as const)
          : media.includes('xml')
            ? ('xml' as const)
            : ('text' as const),
        data
      }
      http.body = body
    }
  }
  const media = setting.openApiResponse?.split('::')[1]?.trim()
  if (media) {
    const selected = responseFor(operation, setting as ContractTestConfig, document)
    if (!selected?.contentType)
      throw new Error('Requested OpenAPI response content type was not found: ' + media)
    setHeader('Accept', selected.contentType)
  }
}

// Circular references remain in the document when they are ignored during parsing.
function hasUnresolvedReference(root: any): boolean {
  const seen = new Set<object>()
  const visit = (value: any): boolean => {
    if (!value || typeof value !== 'object' || seen.has(value)) return false
    seen.add(value)
    if (typeof value.$ref === 'string') {
      const target = value.$ref.startsWith('#/')
        ? value.$ref
            .slice(2)
            .split('/')
            .reduce(
              (node: any, part: string) => node?.[part.replace(/~1/g, '/').replace(/~0/g, '~')],
              root
            )
        : value.$ref === '#'
      if (!target) return true
    }
    return Object.values(value).some(visit)
  }
  return visit(root)
}

function contractAssertions(
  op: PortmanOperation,
  setting: ContractTestConfig,
  document: OpenApiDocument | undefined
): void {
  if (!op.source)
    throw new Error(
      'An OpenAPI operation reference is required for contract tests: ' + op.requestId
    )
  const source = op.source
  const schema = (document as any)?.paths?.[source.path]?.[source.method.toLowerCase()]
  const selected = responseFor(schema, setting, document)
  if (!selected) {
    if (
      setting.openApiResponse ||
      [
        setting.statusSuccess,
        setting.statusCode,
        setting.responseTime,
        setting.contentType,
        setting.jsonBody,
        setting.schemaValidation,
        setting.headersPresent
      ].some(option => option?.enabled)
    ) {
      throw new Error(
        'No matching OpenAPI response for contract tests: ' + source.method + ' ' + source.path
      )
    }
    return
  }
  const add = (option: any, assertion: PortmanAssertion) => {
    if (!option?.enabled) return
    const ref = source.method + '::' + source.path
    if (option.excludeForOperations?.some((x: string) => x === ref || x === source.operationId))
      return
    op.assertions.push(assertion)
    op.hasContractTests = true
  }
  add(setting.statusSuccess, { type: 'status', name: 'Status code is 2xx', code: '2xx' })
  const code = setting.statusCode?.code || selected.code
  if (setting.statusCode?.enabled && !Number.isFinite(code)) {
    throw new Error(
      'A numeric status code is required for contract tests: ' + source.method + ' ' + source.path
    )
  }
  if (Number.isFinite(code))
    add(setting.statusCode, { type: 'status', name: 'Response status code is ' + code, code })
  if (setting.responseTime)
    add(setting.responseTime, {
      type: 'time',
      name: 'Response time is less than ' + setting.responseTime.maxMs + 'ms',
      maxMs: setting.responseTime.maxMs
    })
  if (selected.contentType) {
    add(setting.contentType, {
      type: 'header',
      name: 'Content-Type is ' + selected.contentType,
      header: 'Content-Type',
      check: { contains: selected.contentType }
    })
    if (selected.contentType.includes('json')) {
      add(setting.jsonBody, { type: 'json', name: 'Response has JSON Body' })
      if (selected.content?.schema) {
        let schema = clone(selected.content.schema)
        if (setting.schemaValidation?.additionalProperties !== undefined) {
          schema = withAdditionalProperties(schema, setting.schemaValidation.additionalProperties)
        }
        if (hasUnresolvedReference(schema)) {
          if (setting.schemaValidation?.enabled)
            op.skippedSchemaValidation = 'response is not being validated against your spec!'
        } else
          add(setting.schemaValidation, {
            type: 'json-schema',
            name: 'Schema is valid',
            schema
          })
      }
    }
  } else if (selected.code === 204) {
    add(setting.jsonBody, { type: 'empty', name: 'Response has empty Body' })
  }
  for (const [header, value] of Object.entries(responseHeaders(selected.response))) {
    if ((value as any)?.required)
      add(setting.headersPresent, {
        type: 'header',
        name: 'Response header ' + header + ' is present',
        header,
        check: { exists: true }
      })
  }
}

function responseHeaders(response: any): Record<string, unknown> {
  return response?.headers || {}
}

function valueCheck(test: any): ValueCheck {
  const check: ValueCheck = { exists: !test.notExist }
  if ('value' in test) check.equals = test.value
  if ('contains' in test) check.contains = test.contains
  if ('oneOf' in test) check.oneOf = test.oneOf
  for (const key of ['length', 'minLength', 'maxLength'] as const) {
    if (test[key] !== undefined) check[key] = test[key]
  }
  if (test.assert) check.custom = test.assert
  return check
}

function contentAssertions(op: PortmanOperation, test: any, target: 'body' | 'header'): void {
  const key = test.key
  const label =
    target === 'body' && key === '.'
      ? 'ROOT'
      : target === 'body' && key.includes('[*].') && test.value !== undefined
        ? key.split('[*].').slice(1).join('.')
        : key
  const checks: { name: string; check: ValueCheck }[] = []
  checks.push({
    name:
      target === 'body'
        ? "Content check if '" + label + "' " + (test.notExist ? 'not exists' : 'exists')
        : 'Response header ' + key + ' ' + (test.notExist ? 'does not exists' : 'is present'),
    check: { exists: !test.notExist }
  })
  const subject = target === 'body' ? "'" + label + "'" : "header value for '" + key + "'"
  const value = valueCheck(test)
  if ('equals' in value) {
    const name = target === 'body' ? 'value for ' + subject : subject
    checks.push({
      name: 'Content check if ' + name + " matches '" + String(value.equals) + "'",
      check: { equals: value.equals }
    })
  }
  if (value.contains !== undefined) {
    const name = target === 'body' ? 'value for ' + subject : subject
    checks.push({
      name: 'Content check if ' + name + " contains '" + value.contains + "'",
      check: { contains: value.contains }
    })
  }
  if (value.oneOf) {
    const name = target === 'body' ? 'value for ' + subject : subject
    checks.push({
      name: 'Content check if ' + name + " is matching one of: '" + String(value.oneOf) + "'",
      check: { oneOf: value.oneOf }
    })
  }
  for (const [field, description] of [
    ['length', 'a length'],
    ['minLength', 'a minimum length'],
    ['maxLength', 'a maximum length']
  ] as const) {
    if (value[field] !== undefined) {
      const name = target === 'body' ? 'value of ' + subject : "header value of '" + key + "'"
      checks.push({
        name: 'Content check if ' + name + ' has ' + description + " of '" + value[field] + "'",
        check: { [field]: value[field] }
      })
    }
  }
  if (value.custom) {
    const clean = value.custom
      .replace(/\.\./g, '.')
      .replace(/^\.|\.$/g, '')
      .replace(/'/g, '"')
      .replace(/"/g, "'")
    const name = target === 'body' ? 'value for ' + subject : subject
    checks.push({
      name: 'Content check if ' + name + " '" + clean + "'",
      check: { custom: value.custom }
    })
  }
  for (const [index, { name, check }] of checks.entries()) {
    op.assertions.push(
      target === 'body'
        ? {
            type: 'body',
            name,
            path: key,
            check,
            ...(index ? { whenPresent: true } : {}),
            ...(key.includes('[*]') && test.value !== undefined ? { match: test.value } : {})
          }
        : { type: 'header', name, header: key, check }
    )
  }
}

function applyOverwrite(
  result: PortmanCollection,
  op: PortmanOperation,
  setting: OverwriteRequestConfig,
  document?: OpenApiDocument,
  casing?: string
): void {
  const item = requestAt(result.collection, op.itemPath)
  const http = item.http!
  const expandValue = (value: any): any => {
    if (typeof value !== 'string' || !hasTpl(value)) return value
    const source = op.source
    const operation =
      source && (document as any)?.paths?.[source.path]?.[source.method.toLowerCase()]
    return parseTpl({
      template: value,
      oaOperation: {
        id: source?.operationId,
        path: source?.path,
        method: source?.method.toLowerCase(),
        tags: operation?.tags,
        pathRef: source && source.method + '::' + source.path
      } as any,
      options: { casing }
    })
  }
  const update = (
    entries: any[],
    changes: any[] | undefined,
    type?: string,
    preserveDisabled = false
  ): any[] => {
    for (const change of changes || []) {
      const indexes = entries.flatMap((entry, index) =>
        (!type || entry.type === type) &&
        (change.key.includes('*')
          ? matchWildcard(entry.name, change.key)
          : entry.name === change.key)
          ? [index]
          : []
      )
      if (change.remove) {
        for (const index of indexes.reverse()) entries.splice(index, 1)
        continue
      }
      const value = expandValue(change.value)
      if (indexes.length) {
        for (const index of indexes) {
          if (value !== undefined) {
            entries[index].value =
              change.overwrite === false
                ? String(entries[index].value || '') + String(value)
                : String(value)
            if (!preserveDisabled) delete entries[index].disabled
          }
          if (change.disable !== undefined && (!preserveDisabled || change.disable === true))
            entries[index].disabled = change.disable
          if (change.description) entries[index].description = change.description
        }
      } else if (change.insert !== false && !change.key.includes('*')) {
        entries.push({
          name: change.key,
          value: String(value ?? ''),
          ...(type ? { type } : {}),
          ...(change.disable ? { disabled: true } : {}),
          ...(change.description ? { description: change.description } : {})
        })
      }
    }
    return entries
  }
  if (setting.overwriteRequestHeaders)
    http.headers = update(http.headers || [], setting.overwriteRequestHeaders)
  if (setting.overwriteRequestQueryParams || setting.overwriteRequestPathVariables) {
    const params = update(http.params || [], setting.overwriteRequestQueryParams, 'query')
    for (const change of setting.overwriteRequestPathVariables || []) {
      const exists = params.some(p => p.type === 'path' && p.name === change.key)
      const escaped = change.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const segment = new RegExp('/(?::' + escaped + '|\\{' + escaped + '\\})(?=/|[?#]|$)', 'g')
      if (change.remove && http.url) http.url = http.url.replace(segment, '')
      else if (!exists && change.insert !== false && http.url && !segment.test(http.url)) {
        const suffix = http.url.search(/[?#]/)
        const index = suffix < 0 ? http.url.length : suffix
        http.url =
          http.url.slice(0, index).replace(/\/$/, '') + '/:' + change.key + http.url.slice(index)
      }
      update(params, [change], 'path')
    }
    http.params = params
  }
  if (
    setting.overwriteRequestBaseUrl?.overwrite !== false &&
    setting.overwriteRequestBaseUrl?.value &&
    http.url
  ) {
    http.url = http.url.replace(
      /^\{\{baseUrl\}\}|^https?:\/\/[^/]+/,
      setting.overwriteRequestBaseUrl?.value
    )
  }
  if (setting.overwriteRequestBody?.length) {
    const body = http.body
    if (
      body &&
      !Array.isArray(body) &&
      (body.type === 'form-urlencoded' || body.type === 'multipart-form')
    ) {
      update(body.data, setting.overwriteRequestBody, undefined, true)
      if (body.type === 'multipart-form') for (const entry of body.data) entry.type ||= 'text'
    } else if (!body || Array.isArray(body) || body.type !== 'json') {
      ;(result.metadata.issues ||= []).push({
        severity: body ? 'error' : 'warning',
        capability: 'request-body-overwrite',
        requestId: op.requestId,
        message: 'Body overwrite skipped: request has no supported body'
      })
    } else {
      try {
        const data = parseJsonTemplate(body.data)
        for (const change of setting.overwriteRequestBody) {
          if (change.remove) {
            const parts = _.toPath(change.key)
            const last = parts.pop()
            const parent = parts.length ? _.get(data, parts) : data
            if (Array.isArray(parent) && last !== undefined && /^\d+$/.test(last))
              parent.splice(Number(last), 1)
            else _.unset(data, change.key)
            continue
          }
          if (change.value === undefined || change.insert === false) continue
          let value = expandValue(change.value)
          const old = change.key === '.' ? data : _.get(data, change.key)
          if (change.overwrite === false && old !== undefined) {
            value =
              Array.isArray(old) && Array.isArray(value)
                ? old.concat(value)
                : _.isPlainObject(old) && _.isPlainObject(value)
                  ? { ...old, ...value }
                  : old + value
          }
          if (change.key === '.') {
            if (_.isPlainObject(value)) Object.assign(data, value)
          } else _.set(data, change.key, value)
        }
        body.data = JSON.stringify(data, null, 2)
      } catch {
        ;(result.metadata.issues ||= []).push({
          severity: 'error',
          capability: 'request-body-overwrite',
          requestId: op.requestId,
          message: 'Cannot overwrite an invalid JSON body'
        })
      }
    }
  }
  if (setting.overwriteRequestSecurity) {
    const s = setting.overwriteRequestSecurity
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
}

function addVariables(
  op: PortmanOperation,
  variables: CollectionVariableConfig[],
  casing?: string,
  document?: OpenApiDocument
): void {
  let fixedIndex = 0
  for (const v of variables) {
    const source = v.responseBodyProp
      ? 'response.body'
      : v.responseHeaderProp
        ? 'response.header'
        : v.requestBodyProp
          ? 'request.body'
          : 'value'
    const rawPath = v.responseBodyProp || v.responseHeaderProp || v.requestBodyProp
    const ref = op.source && op.source.method + '::' + op.source.path
    const operation = {
      id: op.source?.operationId,
      path: op.source?.path,
      method: op.source?.method.toLowerCase(),
      pathRef: ref,
      tags:
        op.source &&
        (document as any)?.paths?.[op.source.path]?.[op.source.method.toLowerCase()]?.tags
    }
    const path =
      rawPath && hasTpl(rawPath)
        ? parseTpl({
            template: rawPath,
            oaOperation: operation as any,
            options: { casing, caseOnlyExpressions: true }
          })
        : rawPath
    const varProp = path || '-var-' + ++fixedIndex
    const template = (value?: string) =>
      parseTpl({
        template: value,
        oaOperation: operation as any,
        dynamicValues: {
          opsRef: op.source?.operationId || ref || op.requestId,
          varProp,
          nameProp: path ? (path.startsWith('[') ? path : '.' + path) : ''
        },
        options: { casing }
      })
    const name = v.name && !hasTpl(v.name) ? v.name : template(v.name)
    const value = typeof v.value === 'string' && hasTpl(v.value) ? template(v.value) : v.value
    op.variableAssignments.push({ name, source, path, value })
  }
}

function readScript(file: string): string {
  if (file.startsWith('file:')) {
    const path = file.slice(5)
    if (!fs.existsSync(path) || !fs.statSync(path).isFile())
      throw new Error('Script file not found: ' + path)
    return fs.readFileSync(path, 'utf8')
  }
  return fs.existsSync(file) && fs.statSync(file).isFile() ? fs.readFileSync(file, 'utf8') : file
}

export function enrichCollection(
  input: PortmanCollection,
  config: PortmanConfig,
  document?: OpenApiDocument,
  includeTests = true
): PortmanCollection {
  const result = clone(input)
  const tests = config.tests
  if (
    includeTests &&
    (tests?.contractTests?.length ||
      tests?.variationTests?.length ||
      tests?.integrationTests?.length) &&
    !document
  ) {
    throw new Error('OpenAPI is required for contract tests, variations and integration tests')
  }
  const operations = Object.values(result.operations)
  const originalAssertionCounts = new Map(
    operations.map(op => [op.requestId, op.assertions.length])
  )
  const select = (s: Selector) => operations.filter(op => matches(op, s))
  for (const setting of config.overwrites || [])
    for (const op of select(setting))
      applyOverwrite(result, op, setting, document, config.globals?.variableCasing)
  if (includeTests) {
    for (const setting of tests?.contractTests || [])
      for (const op of select(setting)) {
        const source = op.source
        const operation =
          source && (document as any)?.paths?.[source.path]?.[source.method.toLowerCase()]
        if (setting.openApiOperation?.includes('*') && !responseFor(operation, setting, document)) {
          ;(result.metadata.issues ||= []).push({
            severity: 'warning',
            capability: 'contract-response',
            requestId: op.requestId,
            message: 'No matching OpenAPI response for ' + source?.method + ' ' + source?.path
          })
          continue
        }
        applyMediaPreferences(result, op, setting, document)
        contractAssertions(op, setting, document)
      }
    for (const setting of tests?.contentTests || [])
      for (const op of select(setting)) {
        applyMediaPreferences(result, op, setting, document)
        for (const t of setting.responseBodyTests || []) contentAssertions(op, t, 'body')
        for (const t of setting.responseHeaderTests || []) contentAssertions(op, t, 'header')
      }
    for (const setting of tests?.extendTests || [])
      for (const op of select(setting)) {
        if (setting.tests?.length)
          op.scripts.push({
            runtime: 'postman',
            phase: 'tests',
            code: setting.tests.map(readScript).join('\n'),
            prepend: setting.append === false,
            overwrite: setting.overwrite
          })
      }
  }
  for (const setting of config.assignVariables || [])
    for (const op of select(setting))
      addVariables(op, setting.collectionVariables || [], config.globals?.variableCasing, document)
  for (const setting of config.operationPreRequestScripts || [])
    for (const op of select(setting)) {
      for (const code of setting.scripts || [])
        op.scripts.push({ runtime: 'postman', phase: 'before-request', code: readScript(code) })
    }
  const globals = config.globals
  if (globals?.collectionVariables) {
    result.collection.request ||= {}
    const variables = (result.collection.request.variables ||= [])
    for (const [name, value] of Object.entries(globals.collectionVariables)) {
      const variable = {
        name,
        value:
          typeof value === 'string'
            ? value
            : {
                type:
                  typeof value === 'number'
                    ? ('number' as const)
                    : typeof value === 'boolean'
                      ? ('boolean' as const)
                      : value === null
                        ? ('null' as const)
                        : ('object' as const),
                data: JSON.stringify(value)
              }
      }
      const index = variables.findIndex(v => v.name === name)
      if (index >= 0) variables[index] = variable
      else variables.push(variable)
    }
  }
  for (const [phase, scripts] of [
    ['before-request', globals?.collectionPreRequestScripts],
    ['tests', globals?.collectionTestScripts]
  ] as const) {
    for (const code of scripts || []) {
      result.collection.request ||= {}
      result.collection.request.scripts ||= []
      // Runtime specific collection scripts are emitted only by the Postman plugin.
      result.metadata.globalScripts ||= []
      result.metadata.globalScripts.push({ runtime: 'postman', phase, code: readScript(code) })
    }
  }
  const security = globals?.securityOverwrites
  if (security) {
    result.collection.request ||= {}
    const advanced = advancedSecurity(security, result.collection.request.auth)
    if (security.remove) {
      delete result.metadata.runtimeAuth
      delete result.collection.request.auth
      for (const op of operations) delete requestAt(result.collection, op.itemPath).http!.auth
    } else if (security.bearer) {
      delete result.metadata.runtimeAuth
      result.collection.request.auth = { type: 'bearer', ...security.bearer }
    } else if (security.basic) {
      delete result.metadata.runtimeAuth
      result.collection.request.auth = { type: 'basic', ...security.basic }
    } else if (security.apiKey || security.apikey) {
      delete result.metadata.runtimeAuth
      const key = (security.apiKey || security.apikey)!
      result.collection.request.auth = {
        type: 'apikey',
        key: key.key,
        value: key.value,
        placement: key.in === 'query' ? 'query' : 'header'
      }
    } else if (advanced) {
      result.metadata.runtimeAuth = advanced.runtimeAuth
      if (advanced.auth) result.collection.request.auth = advanced.auth
      else delete result.collection.request.auth
    } else if (Object.keys(security).length) {
      ;(result.metadata.issues ||= []).push({
        severity: 'error',
        capability: 'security-overwrite',
        message: 'Unsupported global security overwrite'
      })
    }
  }
  // Keep explicitly public requests isolated from collection-level credentials.
  const inheritedAuth = result.collection.request?.auth
  if (security && inheritedAuth) {
    for (const op of operations) {
      if (op.inheritedAuth && !op.disableAuth)
        requestAt(result.collection, op.itemPath).http!.auth = clone(inheritedAuth)
    }
  }
  if (inheritedAuth && operations.some(op => op.disableAuth)) {
    for (const op of operations) {
      const http = requestAt(result.collection, op.itemPath).http!
      if (!op.disableAuth && (!http.auth || http.auth === 'inherit'))
        http.auth = clone(inheritedAuth)
    }
    delete result.collection.request!.auth
  }
  const keyValues = globals?.keyValueReplacements || {}
  const values = globals?.valueReplacements || {}
  // Replace user-supplied values only. Collection control fields such as
  // authentication inheritance and request methods must retain their types.
  const replaceValue = (value: any): any => {
    if (typeof value !== 'string') return value
    for (const [search, replacement] of Object.entries(values))
      if (search && value.includes(search)) return replacement
    return value
  }
  const replaceEntries = (entries: any[] = []) => {
    for (const entry of entries) {
      if (Object.prototype.hasOwnProperty.call(keyValues, entry.name))
        entry.value = keyValues[entry.name]
      else entry.value = replaceValue(entry.value)
    }
  }
  const replaceAuth = (auth: any): void => {
    if (!auth || typeof auth !== 'object') return
    const fields = new Set([
      'token',
      'username',
      'password',
      'key',
      'value',
      'accessKeyId',
      'secretAccessKey',
      'sessionToken',
      'accessToken',
      'accessTokenSecret',
      'clientId',
      'clientSecret',
      'authorizationUrl',
      'accessTokenUrl',
      'refreshTokenUrl',
      'callbackUrl',
      'scope',
      'state'
    ])
    for (const [key, value] of Object.entries(auth)) {
      if (value && typeof value === 'object') replaceAuth(value)
      else if (fields.has(key) && typeof value === 'string') {
        const variable = /^\{\{([^{}]+)\}\}$/.exec(value)?.[1]
        const alias = key === 'token' ? 'bearerToken' : key
        const target = [variable, key, alias].find(
          name => name && Object.prototype.hasOwnProperty.call(keyValues, name)
        )
        auth[key] = target ? keyValues[target] : replaceValue(value)
      }
    }
  }
  const replaceJson = (value: any): any => {
    if (Array.isArray(value)) return value.map(replaceJson)
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value).map(([key, child]) => [key, replaceJson(child)])
      )
    return replaceValue(value)
  }
  const replaceBody = (body: any): void => {
    if (!body || Array.isArray(body)) return
    if (body.type === 'form-urlencoded' || body.type === 'multipart-form') replaceEntries(body.data)
    else if (body.type === 'json' && Object.keys(values).length) {
      try {
        body.data = rawJsonTemplate(
          JSON.stringify(replaceJson(parseJsonTemplate(body.data)), null, 2)
        )
      } catch {
        // Keep dynamic or nonstandard JSON examples intact if parsing fails.
      }
    } else if (['text', 'xml', 'sparql', 'html'].includes(body.type))
      body.data = replaceValue(body.data)
  }
  replaceEntries(result.collection.request?.variables as any[])
  for (const environment of result.collection.config?.environments || [])
    replaceEntries(environment.variables)
  replaceAuth(result.collection.request?.auth)
  replaceAuth(result.metadata.runtimeAuth?.parameters)
  for (const op of operations) {
    const http = requestAt(result.collection, op.itemPath).http!
    replaceEntries(http.headers)
    replaceEntries(http.params)
    replaceAuth(http.auth)
    replaceAuth(op.runtimeAuth?.parameters)
    for (const variable of (requestAt(result.collection, op.itemPath).runtime?.variables ||
      []) as any[])
      variable.value = replaceValue(variable.value)
    replaceBody(http.body)
    for (const example of requestAt(result.collection, op.itemPath).examples || []) {
      replaceEntries(example.request?.headers)
      replaceEntries(example.request?.params)
      replaceBody(example.request?.body)
      replaceEntries(example.response?.headers)
      replaceBody(example.response?.body)
    }
  }
  if (globals?.stripResponseExamples) {
    for (const op of operations) delete requestAt(result.collection, op.itemPath).examples
  }
  if (globals?.rawReplacements?.length)
    result.metadata.rawReplacements = clone(globals.rawReplacements)
  if (globals?.portmanReplacements?.length) {
    result.metadata.replacements = clone(globals.portmanReplacements)
  }
  if (includeTests) {
    const addVariation = (
      base: PortmanOperation,
      variation: VariationConfig,
      folder: any,
      folderPath: number[],
      defaults: { openApiRequest?: string; openApiResponse?: string } = {},
      integration = false
    ) => {
      if (variation.fuzzing?.length && !base.source) {
        throw new Error('An OpenAPI operation reference is required for fuzzing: ' + base.requestId)
      }
      if (variation.fuzzing?.length && base.source) {
        const pathItem = (document as any)?.paths?.[base.source.path]
        const operation = pathItem?.[base.source.method.toLowerCase()]
        for (const fuzz of fuzzCases(
          variation,
          operation,
          pathItem,
          requestAt(result.collection, base.itemPath).http,
          document
        )) {
          const overwrites = Array.isArray(variation.overwrites)
            ? variation.overwrites
            : variation.overwrites
              ? [variation.overwrites]
              : []
          addVariation(
            base,
            {
              ...variation,
              name: variation.name + '][' + fuzz.name,
              fuzzing: [],
              overwrites: [...overwrites, fuzz.overwrite]
            },
            folder,
            folderPath,
            defaults,
            integration
          )
        }
        return
      }
      const item = clone(requestAt(result.collection, base.itemPath))
      item.info ||= {}
      item.info.name = integration
        ? variation.name
        : (item.info.name || base.source?.operationId || base.requestId) +
          '[' +
          variation.name +
          ']'
      const itemPath = [...folderPath, folder.items.length]
      folder.items.push(item)
      const op: PortmanOperation = {
        requestId: stableId('variation_', [
          base.requestId,
          variation.name,
          variation.openApiRequest,
          variation.openApiResponse
        ]),
        itemPath,
        source: base.source,
        assertions: [],
        variableAssignments: [],
        scripts: [],
        ...(base.savedResponses ? { savedResponses: clone(base.savedResponses) } : {})
      }
      const baseId = op.requestId
      let occurrence = 1
      while (result.operations[op.requestId]) op.requestId = baseId + '_' + ++occurrence
      result.operations[op.requestId] = op
      const preferences = {
        openApiRequest: variation.openApiRequest || defaults.openApiRequest,
        openApiResponse: variation.openApiResponse || defaults.openApiResponse
      }
      applyMediaPreferences(result, op, preferences, document)
      for (const overwrite of Array.isArray(variation.overwrites)
        ? variation.overwrites
        : variation.overwrites
          ? [variation.overwrites]
          : [])
        applyOverwrite(result, op, overwrite, document, config.globals?.variableCasing)
      for (const test of variation.tests?.contractTests || []) {
        const effective = { ...preferences, ...test }
        applyMediaPreferences(result, op, effective, document)
        contractAssertions(op, effective, document)
      }
      const contentTests = [variation.tests || {}, ...(variation.tests?.contentTests || [])]
      for (const content of contentTests)
        for (const test of content.responseBodyTests || []) contentAssertions(op, test, 'body')
      for (const content of contentTests)
        for (const test of content.responseHeaderTests || []) contentAssertions(op, test, 'header')
      for (const setting of variation.assignVariables || [])
        addVariables(op, setting.collectionVariables, config.globals?.variableCasing, document)
      for (const setting of [
        ...(variation.extendTests || []),
        ...(variation.tests?.extendTests || [])
      ])
        for (const code of setting.tests || [])
          op.scripts.push({
            runtime: 'postman',
            phase: 'tests',
            code: readScript(code),
            overwrite: setting.overwrite,
            prepend: setting.append === false
          })
      for (const setting of variation.operationPreRequestScripts || [])
        for (const code of setting.scripts || [])
          op.scripts.push({ runtime: 'postman', phase: 'before-request', code: readScript(code) })
    }
    const expandVariation = (
      base: PortmanOperation,
      variation: VariationConfig,
      folder: any,
      folderPath: number[],
      defaults: { openApiRequest?: string; openApiResponse?: string },
      integration = false
    ) => {
      const source = base.source
      const operation =
        source && (document as any)?.paths?.[source.path]?.[source.method.toLowerCase()]
      const request = variation.openApiRequest || defaults.openApiRequest
      const response = variation.openApiResponse || defaults.openApiResponse
      const requestMatches = request?.includes('*')
        ? Object.keys(operation?.requestBody?.content || {}).filter(type =>
            matchWildcard(type, request)
          )
        : []
      const [code, media] = (response || '').split('::')
      const responses = operation?.responses || {}
      const codes = code.includes('*')
        ? Object.keys(responses).filter(key => matchWildcard(key, code))
        : [code]
      const selectedCodes = codes.length ? codes : [code]
      for (const selectedRequest of requestMatches.length ? requestMatches : [request]) {
        for (const selectedCode of selectedCodes) {
          const types = media?.includes('*')
            ? Object.keys(responses[selectedCode]?.content || {}).filter(type =>
                matchWildcard(type, media)
              )
            : []
          const selectedTypes = types.length ? types : [media]
          for (const selectedType of selectedTypes) {
            const suffix =
              (selectedCodes.length > 1 ? '[' + selectedCode + ']' : '') +
              (requestMatches.length > 1 ? '[' + selectedRequest + ']' : '') +
              (selectedTypes.length > 1 ? '[' + selectedType + ']' : '')
            addVariation(
              base,
              {
                ...variation,
                name: variation.name + (suffix ? '][' + suffix.slice(1, -1) : ''),
                openApiRequest: selectedRequest,
                openApiResponse:
                  selectedCode + (selectedType ? '::' + selectedType : '') || undefined
              },
              folder,
              folderPath,
              defaults,
              integration
            )
          }
        }
      }
    }
    let variationRoot: any
    let variationRootIndex = -1
    const variationGroups = new Map<any, { folder: any; path: number[] }>()
    for (const setting of tests?.variationTests || [])
      for (const base of select(setting)) {
        result.collection.items ||= []
        if (!variationRoot) {
          variationRoot = { info: { name: 'Variation Tests', type: 'folder' }, items: [] }
          variationRootIndex = result.collection.items.push(variationRoot) - 1
        }
        let parent: any = result.collection
        for (const index of base.itemPath.slice(0, -1)) parent = parent.items[index]
        let folder = variationRoot
        let folderPath = [variationRootIndex]
        {
          let group = variationGroups.get(parent)
          if (!group) {
            const child = {
              info: {
                name: (parent.info?.name || result.metadata.name) + ' Variations',
                type: 'folder'
              },
              items: []
            }
            group = {
              folder: child,
              path: [variationRootIndex, variationRoot.items.push(child) - 1]
            }
            variationGroups.set(parent, group)
          }
          folder = group.folder
          folderPath = group.path
        }
        for (const variation of setting.variations || [])
          expandVariation(base, variation, folder, folderPath, setting)
      }
    let integrationRoot: any
    let integrationRootIndex = -1
    for (const setting of tests?.integrationTests || []) {
      result.collection.items ||= []
      if (!integrationRoot) {
        integrationRoot = { info: { name: 'Integration Tests', type: 'folder' }, items: [] }
        integrationRootIndex = result.collection.items.push(integrationRoot) - 1
      }
      const folder = { info: { name: setting.name, type: 'folder' as const }, items: [] as any[] }
      const index = integrationRoot.items.push(folder) - 1
      for (const operation of setting.operations || []) {
        const base = operations.find(op => op.source?.operationId === operation.openApiOperationId)
        if (!base) throw new Error('Unknown integration operation: ' + operation.openApiOperationId)
        for (const variation of operation.variations || [])
          expandVariation(base, variation, folder, [integrationRootIndex, index], operation, true)
      }
    }
  }
  if (globals?.orderOfOperations?.length || globals?.orderOfFolders?.length) {
    const identities = new Map(
      Object.values(result.operations).map(op => [requestAt(result.collection, op.itemPath), op])
    )
    const rank = (item: any): number => {
      const op = identities.get(item)
      const source = op?.source
      if (source) {
        const index =
          globals?.orderOfOperations?.findIndex(pattern => {
            const [method, path] = pattern.split('::')
            return (
              !!path &&
              (method === '*' || method.toUpperCase() === source.method) &&
              matchPath(path, source.path)
            )
          }) ?? -1
        return index < 0 ? Number.MAX_SAFE_INTEGER : index
      }
      const index = globals?.orderOfFolders?.indexOf(item.info?.name) ?? -1
      return index < 0 ? Number.MAX_SAFE_INTEGER : index
    }
    const sort = (items: any[] = []): void => {
      items.sort((a, b) => {
        if (globals?.orderOfFolders?.length && !!a.items !== !!b.items) return a.items ? -1 : 1
        return rank(a) - rank(b)
      })
      for (const item of items) if (item.items) sort(item.items)
    }
    sort(result.collection.items)
    const update = (items: any[] = [], parent: number[] = []): void =>
      items.forEach((item, index) => {
        const location = [...parent, index]
        const op = identities.get(item)
        if (op) op.itemPath = location
        if (item.items) update(item.items, location)
      })
    update(result.collection.items)
  }
  const separator = globals?.separatorSymbol ?? '::'
  for (const op of Object.values(result.operations)) {
    const http = requestAt(result.collection, op.itemPath).http!
    const method = (op.source?.method || http.method || 'GET').toUpperCase()
    const path = (
      op.source?.path ||
      (http.url || '/').replace(/^\{\{[^}]+\}\}|^https?:\/\/[^/]+/i, '').split(/[?#]/)[0] ||
      '/'
    ).replace(/\{([^{}]+)\}/g, ':$1')
    const target = '[' + method + ']' + separator + path
    const prefix = target + ' - '
    if (op.skippedSchemaValidation)
      op.skippedSchemaValidation = target + ' ' + op.skippedSchemaValidation
    for (const assertion of op.assertions.slice(originalAssertionCounts.get(op.requestId) || 0))
      assertion.name = prefix + assertion.name
  }
  return result
}
