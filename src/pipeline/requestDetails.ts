import { requestValue } from './requestSchema'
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
  if (operation.description || operation.summary)
    item.docs = operation.description || operation.summary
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
      const value = JSON.parse(http.body.data)
      http.body.data = JSON.stringify(requestValue(value, requestSchema.schema, doc), null, 2)
    } catch {
      /* Leave non-JSON examples untouched. */
    }
  }
  const header = (name: string, value: string) => {
    http.headers ||= []
    if (!http.headers.some(h => h.name.toLowerCase() === name.toLowerCase()))
      http.headers.push({ name, value })
  }
  const parameters = [...(pathItem.parameters || []), ...(operation.parameters || [])]
  for (const parameter of parameters) {
    if (!parameter?.name) continue
    const schema = parameter.schema || parameter
    const example =
      parameter.example ??
      parameter['x-example'] ??
      schema.example ??
      schema['x-example'] ??
      schema.default
    if (parameter.in === 'path' && example !== undefined) {
      const current = http.params?.find(p => p.type === 'path' && p.name === parameter.name)
      if (current && !current.value) current.value = String(example)
    }
    if (parameter.in === 'cookie' && (parameter.required || options.enableOptionalParameters)) {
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
      const names = new Set([parameter.name, ...Object.keys(properties)])
      http.params = (http.params || []).filter(p => p.type !== 'query' || !names.has(p.name))
      const values = example || {}
      for (const [key, property] of Object.entries(properties) as [string, any][]) {
        const value = values[key] ?? property.example ?? property.default
        if (value === undefined) continue
        http.params.push({
          name: parameter.name + '[' + key + ']',
          value: String(value),
          type: 'query',
          disabled: !(
            parameter.required ||
            options.enableOptionalParameters ||
            example !== undefined
          )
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
