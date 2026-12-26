import { changeCase } from 'openapi-format'
import { requestAt } from '../model'
import type { PortmanCollection, PortmanOperation } from '../model'

export function applyAuthVariableCasing(
  result: PortmanCollection,
  operations: PortmanOperation[],
  casing?: string,
  configuredAuth = false
): void {
  if (!casing) return
  const rename = (auth: any): void => {
    if (!auth || auth === 'inherit') return
    const fields =
      auth.type === 'bearer' ? ['token'] : auth.type === 'apikey' ? ['key', 'value'] : []
    for (const field of fields) {
      const match = typeof auth[field] === 'string' && /^\{\{([^{}]+)\}\}$/.exec(auth[field])
      if (match) auth[field] = '{{' + changeCase(match[1], casing as any) + '}}'
    }
  }
  // Explicit security overwrites may refer to external variables whose names
  // must be preserved. Converted OpenAPI auth uses generated placeholders.
  const original = result.collection.request?.auth
  const configured = configuredAuth ? JSON.stringify(original) : undefined
  if (!configuredAuth && operations.some(op => op.source)) rename(original)
  for (const op of operations) {
    const http = requestAt(result.collection, op.itemPath).http
    if (
      http &&
      op.source &&
      !op.disableAuth &&
      (!configured || JSON.stringify(http.auth) !== configured)
    )
      rename(http.auth)
  }
}
