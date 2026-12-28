import type { Auth, HttpDetails } from '../core/openCollectionTypes'
import { rawJsonTemplate } from './jsonTemplates'

export type RequestHeader = { name: string; value: string }

// Merge inherited headers in order. A disabled request header removes the
// inherited value, including when its name differs only in case.
export function prepareHeaders(
  headers: NonNullable<HttpDetails['headers']>,
  render: (value: string) => string = value => value
): Map<string, RequestHeader> {
  const result = new Map<string, RequestHeader>()
  for (const header of headers) {
    const name = render(header.name)
    if (header.disabled) result.delete(name.toLowerCase())
    else result.set(name.toLowerCase(), { name, value: render(header.value) })
  }
  return result
}

export function prepareAuthentication(
  auth: Auth | undefined,
  render: (value: string) => string = value => value,
  runtime = false
): { header?: RequestHeader; query?: RequestHeader; unsupported?: string } {
  if (!auth || auth === 'inherit') return {}
  if (auth.type === 'bearer')
    return { header: { name: 'Authorization', value: 'Bearer ' + render(auth.token || '') } }
  if (auth.type === 'basic') {
    const username = render(auth.username || '')
    const password = render(auth.password || '')
    if (!runtime && /\{\{/.test(username + password)) return { unsupported: 'basic' }
    return {
      header: {
        name: 'Authorization',
        value: 'Basic ' + Buffer.from(username + ':' + password).toString('base64')
      }
    }
  }
  if (auth.type === 'apikey' && auth.key) {
    const entry = { name: render(auth.key), value: render(auth.value || '') }
    return auth.placement === 'query' ? { query: entry } : { header: entry }
  }
  return { unsupported: auth.type }
}

export function textBody(type: string, data: string): string {
  return type === 'json' ? rawJsonTemplate(data) : data
}

export function effectiveAuth(
  auth: Auth | undefined,
  inherited: Auth | undefined,
  disabled = false
): Auth | undefined {
  if (disabled) return undefined
  const selected = auth && auth !== 'inherit' ? auth : inherited
  return selected === 'inherit' ? undefined : selected
}

export function selectedBody(body: HttpDetails['body']): any {
  return Array.isArray(body) ? (body.find(value => value.selected) || body[0])?.body : body
}

export function bodyContentType(type: string): string | undefined {
  return {
    json: 'application/json',
    text: 'text/plain',
    xml: 'application/xml',
    sparql: 'application/sparql-query',
    'form-urlencoded': 'application/x-www-form-urlencoded'
  }[type]
}

export function variableValueString(value: unknown): string {
  if (Array.isArray(value)) value = (value.find(v => v.selected) || value[0])?.value
  return value !== null && typeof value === 'object'
    ? String((value as { data?: unknown }).data ?? '')
    : String(value ?? '')
}
