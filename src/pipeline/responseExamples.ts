import { STATUS_CODES } from 'http'
import type { HttpRequest, HttpRequestExample } from '@opencollection/types/dist/requests/http'
import { clone, SavedResponse } from './model'
import { parseJsonTemplate } from './jsonTemplates'
import { orderRequiredFirst, responseValue } from './requestSchema'
import { expandGeneratedArrays, schemaExample } from './schemaExamples'

function resolve(value: any, document: any): any {
  for (let depth = 0; value?.$ref?.startsWith('#/') && depth < 100; depth++) {
    value = value.$ref
      .slice(2)
      .split('/')
      .reduce(
        (target: any, part: string) => target?.[part.replace(/~1/g, '/').replace(/~0/g, '~')],
        document
      )
  }
  return value
}

// The upstream converter does not retain the response key of range and default responses.
function responseCode(example: HttpRequestExample, responses: any, document: any) {
  const status = String(example.response?.status || '')
  if (status && responses[status]) return status
  const codes = Object.keys(responses).filter(code => !/^\d+$/.test(code))
  return (
    codes.find(code => example.name?.startsWith(code + ' Response')) ||
    codes.find(code =>
      Object.values(resolve(responses[code], document)?.content || {}).some(media =>
        exampleNames(media, document).some(
          name => example.name === name || example.name?.startsWith(name + ' (')
        )
      )
    )
  )
}

function exampleNames(media: any, document: any, keys?: Set<string>): string[] {
  return Object.entries(media?.examples || {})
    .filter(([key]) => !keys || keys.has(key))
    .map(([key, value]) => (resolve(value, document) as any)?.summary || key)
}

// Align converted examples with the completed request, and select the examples to save.
// Like the legacy pipeline, this is one example of every documented response, preferably
// JSON, or every response example that has a request example with the same key.
export function completeResponseExamples(
  item: HttpRequest,
  operationInput: unknown,
  document: unknown,
  schemaResolution = false
): SavedResponse[] {
  const operation = operationInput as any
  const responses = operation?.responses || {}
  const http = item.http!
  const saved = new Map<string, (SavedResponse & { json: boolean })[]>()
  const requestKeys = new Set<string>(
    Object.values(operation?.requestBody?.content || {}).flatMap((media: any) =>
      Object.keys(media?.examples || {})
    )
  )
  item.examples?.forEach((example, index) => {
    const code = responseCode(example, responses, document)
    if (!code) return
    const response = resolve(responses[code], document)
    const result = (example.response ||= {})
    if (/^[1-5]XX$/i.test(code)) {
      result.status = Number(code[0]) * 100
      result.statusText = STATUS_CODES[result.status]
    }
    const contentType = result.headers?.find(h => h.name.toLowerCase() === 'content-type')?.value
    const body = requestKeys.size ? example.request?.body : http.body
    example.request = {
      url: http.url,
      method: http.method,
      headers: clone(http.headers || [])
        .filter(h => h.name.toLowerCase() !== 'accept' || contentType)
        .map(h => (h.name.toLowerCase() === 'accept' ? { ...h, value: contentType! } : h)),
      params: clone(http.params || []),
      ...(body && !Array.isArray(body) ? { body: clone(body) } : {})
    }
    const media = response?.content?.[contentType || ''] || response
    if (
      result.body?.type === 'json' &&
      media?.schema &&
      media.example === undefined &&
      media.examples === undefined
    ) {
      try {
        let value = schemaResolution
          ? schemaExample(media.schema, document, undefined, 'writeOnly')
          : expandGeneratedArrays(parseJsonTemplate(result.body.data), media.schema, document)
        value = responseValue(value, media.schema, document)
        result.body.data = JSON.stringify(
          orderRequiredFirst(value, media.schema, document),
          null,
          2
        )
      } catch {
        /* Keep the converted example when it is not JSON or its schema is circular. */
      }
    }
    for (const [name, input] of Object.entries(response?.headers || {})) {
      const header = resolve(input, document)
      const schema = resolve(header?.schema, document)
      const value = header?.example ?? schema?.example ?? schema?.default
      if (!header?.required || value === undefined) continue
      result.headers ||= []
      if (!result.headers.some(h => h.name.toLowerCase() === name.toLowerCase()))
        result.headers.push({ name, value: String(value) })
    }
    const entry = {
      example: index,
      name: response?.description || code,
      json: result.body?.type === 'json'
    }
    const current = saved.get(code)
    const paired = exampleNames(media, document, requestKeys).includes(example.name || '')
    if (!current || (entry.json && !current[0].json)) saved.set(code, [entry])
    else if (paired && entry.json === current[0].json) current.push(entry)
  })
  return Array.from(saved.values()).flatMap(entries =>
    entries.map(({ example, name }) => ({ example, name }))
  )
}
