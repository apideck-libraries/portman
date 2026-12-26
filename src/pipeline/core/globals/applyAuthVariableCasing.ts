import { changeCase } from 'openapi-format'
import { clone, requestAt } from '../model'
import type { PortmanCollection, PortmanOperation } from '../model'

export function applyAuthVariableCasing(
  result: PortmanCollection,
  operations: PortmanOperation[],
  casing?: string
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
  // The legacy converter writes auth on requests as well as the collection.
  // Preserve those original request values when casing the collection default.
  const original = result.collection.request?.auth
  if (!original || original === 'inherit') return
  const previous = clone(original)
  rename(result.collection.request?.auth)
  if (JSON.stringify(previous) === JSON.stringify(result.collection.request?.auth)) return
  for (const op of operations) {
    const http = requestAt(result.collection, op.itemPath).http
    if (http && !op.disableAuth && (!http.auth || http.auth === 'inherit'))
      http.auth = clone(previous)
  }
}
