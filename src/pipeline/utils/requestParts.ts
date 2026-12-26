import type { Auth, HttpDetails } from '../core/openCollectionTypes'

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
