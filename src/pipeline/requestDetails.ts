import { requestValue, orderRequiredFirst } from './requestSchema'
import { parseJsonTemplate } from './jsonTemplates'
import { expandGeneratedArrays } from './schemaExamples'
import type { HttpRequest } from '@opencollection/types/dist/requests/http'

// Restore OpenAPI serialization details that the upstream request converter omits.
export function completeRequest(
  item: HttpRequest,
  document: unknown,
  path: string,
  method: string,
  options: Record<string, unknown>
): void {
  const doc = document as any
  const pathItem = doc.paths?.[path] || {}
  const operation = pathItem[method.toLowerCase()] || {}
  const http = item.http!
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
    if (schema?.$ref?.startsWith('#/'))
      schema = schema.$ref
        .slice(2)
        .split('/')
        .reduce(
          (value: any, part: string) => value?.[part.replace(/~1/g, '/').replace(/~0/g, '~')],
          doc
        )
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
    return parameter.$ref
      .slice(2)
      .split('/')
      .reduce(
        (value: any, part: string) => value?.[part.replace(/~1/g, '/').replace(/~0/g, '~')],
        doc
      )
  }
  const parameters = [...(pathItem.parameters || []), ...(operation.parameters || [])]
    .map(resolveParameter)
    .filter(Boolean)
  const effective = new Map<string, any>()
  for (const parameter of parameters) effective.set(parameter.in + ':' + parameter.name, parameter)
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
    const responses = operation.responses || {}
    const response = Object.entries(responses).find(([code]) => /^2\d\d$/.test(code))?.[1] as any
    const accept = doc.swagger
      ? (operation.produces || doc.produces || ['*/*'])[0]
      : Object.keys(response?.content || {})[0]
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
