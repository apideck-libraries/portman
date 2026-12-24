import type { ContractTestConfig } from '../../../types'
import { getRequestBodyExample, matchWildcard } from '../../../utils'
import { requestValue } from '../../input/requestSchema'
import { clone, requestAt } from '../model'
import type {
  OpenApiDocument,
  PortmanCollection,
  PortmanOperation,
  PortmanAssertion
} from '../model'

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

type ResponseSelection = { code: number; response: any; contentType?: string; content?: any }

export function responseFor(
  operation: Record<string, any> | undefined,
  setting: ContractTestConfig,
  document?: OpenApiDocument
): ResponseSelection | undefined {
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
    operation?.produces || (document as any)?.produces || Object.keys(response.examples || {})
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

export function applyMediaPreferences(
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

export function contractAssertions(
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
