import { operationFor, resolveRef } from '../utils/openapiReferences'
import { requestValue, orderRequiredFirst } from '../utils/requestSchema'
import { parseJsonTemplate } from '../utils/jsonTemplates'
import { expandGeneratedArrays } from './schemaExamples'
import type { HttpRequest } from '../core/openCollectionTypes'

// Prefer a successful response with content, then default, then any other
// documented response with content. Empty responses do not supply a media type.
function responseMediaType(responses: Record<string, any>, document: unknown): string | undefined {
  const entries = Object.entries(responses)
  const ordered = [
    ...entries.filter(([code]) => /^2(?:\d\d|XX)$/i.test(code)),
    ...entries.filter(([code]) => code === 'default'),
    ...entries.filter(([code]) => !/^2(?:\d\d|XX)$/i.test(code) && code !== 'default')
  ]
  for (const [, input] of ordered) {
    let response: any = input
    for (let depth = 0; response?.$ref?.startsWith('#/') && depth < 100; depth++)
      response = resolveRef(document, response.$ref)
    const media = Object.keys(response?.content || {})[0]
    if (media) return media
  }
  return undefined
}

// Restore OpenAPI serialization details that the upstream request converter omits.
export function completeRequest(
  item: HttpRequest,
  document: unknown,
  path: string,
  method: string,
  options: Record<string, unknown>,
  additional = false
): void {
  const doc = document as any
  const pathItem = doc.paths?.[path] || {}
  const operation = operationFor(doc, { path, method, additional }) || {}
  const http = item.http!
  // Bruno emits this setting even when the OpenAPI document has no redirect
  // policy. Leave it unset so the native runner's options control redirects.
  if (item.settings) delete item.settings.followRedirects
  // The converter may synthesize a description from the operation summary.
  // Preserve only the description actually supplied by the contract.
  delete item.docs
  if (item.info) delete item.info.description
  if (operation.description) item.docs = operation.description
  const content = operation.requestBody?.content || {}
  const contentType = http.headers?.find(h => h.name.toLowerCase() === 'content-type')?.value
  const requestSchema = (content[contentType || ''] ||
    Object.values(content)[0] ||
    [...(pathItem.parameters || []), ...(operation.parameters || [])].find(
      p => p.in === 'body'
    )) as any
  if (
    http.body &&
    !Array.isArray(http.body) &&
    http.body.type === 'json' &&
    requestSchema?.schema
  ) {
    try {
      let value = parseJsonTemplate(http.body.data)
      const explicitExample =
        requestSchema.example !== undefined || requestSchema.examples !== undefined
      if (
        !explicitExample &&
        String(options.exampleParametersResolution || 'Example').toLowerCase() !== 'schema'
      )
        value = expandGeneratedArrays(value, requestSchema.schema, doc)
      value = requestValue(value, requestSchema.schema, doc)
      if (!explicitExample) value = orderRequiredFirst(value, requestSchema.schema, doc)
      http.body.data = JSON.stringify(value, null, 2)
    } catch {
      /* Leave non-JSON examples untouched. */
    }
  }
  if (
    http.body &&
    !Array.isArray(http.body) &&
    (http.body.type === 'form-urlencoded' || http.body.type === 'multipart-form')
  ) {
    let schema = requestSchema?.schema
    if (schema?.$ref?.startsWith('#/')) schema = resolveRef<any>(doc, schema.$ref)
    if (schema?.properties) {
      const required = new Set(schema.required || [])
      for (const entry of http.body.data) {
        if (entry.name in schema.properties)
          entry.disabled = !required.has(entry.name) && options.enableOptionalParameters !== true
      }
    }
  }
  const header = (name: string, value: string) => {
    http.headers ||= []
    if (!http.headers.some(h => h.name.toLowerCase() === name.toLowerCase()))
      http.headers.push({ name, value })
  }
  const resolveParameter = (parameter: any): any => {
    if (!parameter?.$ref?.startsWith('#/')) return parameter
    return resolveRef<any>(doc, parameter.$ref)
  }
  const parameters = [...(pathItem.parameters || []), ...(operation.parameters || [])]
    .map(resolveParameter)
    .filter(Boolean)
  const effective = new Map<string, any>()
  for (const parameter of parameters) effective.set(parameter.in + ':' + parameter.name, parameter)
  // A path-level parameter can be overridden by an operation-level one.
  // Upstream may retain both entries. Preserve repeated array values, which
  // are valid for exploded query parameters.
  const seenQuery = new Set<string>()
  if (http.params)
    http.params = http.params
      .slice()
      .reverse()
      .filter(entry => {
        if (entry.type !== 'query') return true
        const definition = effective.get('query:' + entry.name)
        if ((definition?.schema || definition)?.type === 'array') return true
        if (seenQuery.has(entry.name)) return false
        seenQuery.add(entry.name)
        return true
      })
      .reverse()
  for (const parameter of effective.values()) {
    if (!parameter?.name) continue
    const description = (parameter.required ? '(Required) ' : '') + (parameter.description || '')
    if (description.trim()) {
      if (parameter.in === 'header') {
        for (const entry of http.headers || [])
          if (entry.name.toLowerCase() === parameter.name.toLowerCase())
            entry.description = description.trimEnd()
      } else {
        for (const entry of http.params || [])
          if (
            entry.type === parameter.in &&
            (entry.name === parameter.name || entry.name.startsWith(parameter.name + '['))
          )
            entry.description = description.trimEnd()
      }
    }
    const schema = parameter.schema || parameter
    const example =
      parameter.example ??
      parameter['x-example'] ??
      schema.example ??
      schema['x-example'] ??
      schema.default
    if (options.enableOptionalParameters === false && !parameter.required) {
      const properties =
        schema.type === 'object' &&
        parameter.in === 'query' &&
        (parameter.style || 'form') === 'form' &&
        parameter.explode !== false
          ? Object.keys(schema.properties || {})
          : []
      const matches = (name: string) =>
        name === parameter.name ||
        name.startsWith(parameter.name + '[') ||
        properties.includes(name)
      if (parameter.in === 'query') {
        for (const entry of http.params || [])
          if (entry.type === 'query' && matches(entry.name)) entry.disabled = true
      } else if (parameter.in === 'header') {
        for (const entry of http.headers || [])
          if (entry.name.toLowerCase() === parameter.name.toLowerCase()) entry.disabled = true
      }
    }
    if (parameter.in === 'path' && example !== undefined) {
      const current = http.params?.find(p => p.type === 'path' && p.name === parameter.name)
      if (current && !current.value) current.value = String(example)
    }
    if (
      parameter.in === 'cookie' &&
      (parameter.required || options.enableOptionalParameters !== false)
    ) {
      const value =
        example === undefined ? '{{' + parameter.name + '}}' : encodeURIComponent(String(example))
      const cookie = encodeURIComponent(parameter.name) + '=' + value
      http.headers ||= []
      const existing = http.headers.find(h => h.name.toLowerCase() === 'cookie')
      if (existing) existing.value += '; ' + cookie
      else header('Cookie', cookie)
    }
    if (parameter.in === 'query' && parameter.style === 'deepObject' && schema.type === 'object') {
      const properties = schema.properties || {}
      const otherNames = new Set(
        [...effective.values()]
          .filter(p => p.in === 'query' && p.name !== parameter.name)
          .map(p => p.name)
      )
      const names = new Set([
        parameter.name,
        ...Object.keys(properties).filter(name => !otherNames.has(name))
      ])
      http.params = (http.params || []).filter(
        p => p.type !== 'query' || (!names.has(p.name) && !p.name.startsWith(parameter.name + '['))
      )
      const values = example || {}
      for (const [key, property] of Object.entries(properties) as [string, any][]) {
        const value =
          example && typeof example === 'object'
            ? values[key]
            : (property.example ?? property.default)
        if (value === undefined) continue
        http.params.push({
          name: parameter.name + '[' + key + ']',
          value: String(value),
          type: 'query',
          ...(parameter.description ? { description: parameter.description } : {}),
          disabled: options.enableOptionalParameters === false && !parameter.required
        })
      }
    }
  }
  if (options.keepImplicitHeaders !== false) {
    const accept = doc.swagger
      ? (operation.produces || doc.produces || ['*/*'])[0]
      : responseMediaType(operation.responses || {}, doc)
    if (accept) header('Accept', accept)
    const contentType = doc.swagger
      ? (operation.consumes || doc.consumes || [])[0]
      : Object.keys(operation.requestBody?.content || {})[0]
    if (contentType) header('Content-Type', contentType)
  }
  if (
    http.body &&
    !Array.isArray(http.body) &&
    http.body.type === 'xml' &&
    !http.body.data.trimStart().startsWith('<?xml')
  ) {
    http.body.data = '<?xml version="1.0" encoding="UTF-8"?>\n' + http.body.data
  }
}
