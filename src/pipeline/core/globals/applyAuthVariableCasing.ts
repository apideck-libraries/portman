import { changeCase } from 'openapi-format'
import { requestAt } from '../model'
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
  rename(result.collection.request?.auth)
  for (const op of operations) rename(requestAt(result.collection, op.itemPath).http?.auth)
}
