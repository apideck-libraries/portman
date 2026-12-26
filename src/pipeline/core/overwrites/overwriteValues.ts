import { operationFor } from '../../utils/openapiReferences'
import type { OpenApiDocument, PortmanOperation } from '../model'
import { hasTpl, parseTpl, matchWildcard } from '../../../utils'

export function createValueExpander(
  op: PortmanOperation,
  document?: OpenApiDocument,
  casing?: string
): (value: any) => any {
  const expandValue = (value: any): any => {
    if (typeof value !== 'string' || !hasTpl(value)) return value
    const source = op.source
    const operation = operationFor(document, source)
    return parseTpl({
      template: value,
      oaOperation: {
        id: source?.operationId,
        path: source?.path,
        method: source?.method.toLowerCase(),
        tags: operation?.tags,
        pathRef: source && source.method + '::' + source.path
      } as any,
      options: { casing }
    })
  }
  return expandValue
}

export function updateEntries(
  expandValue: (value: any) => any,
  entries: any[],
  changes: any[] | undefined,
  type?: string,
  preserveDisabled = false
): any[] {
  for (const change of changes || []) {
    const indexes = entries.flatMap((entry, index) =>
      (!type || entry.type === type) &&
      (change.key.includes('*') ? matchWildcard(entry.name, change.key) : entry.name === change.key)
        ? [index]
        : []
    )
    if (change.remove) {
      for (const index of indexes.reverse()) entries.splice(index, 1)
      continue
    }
    const value = expandValue(change.value)
    if (indexes.length) {
      for (const index of indexes) {
        if (value !== undefined) {
          entries[index].value =
            change.overwrite === false
              ? String(entries[index].value || '') + String(value)
              : String(value)
          if (!preserveDisabled) delete entries[index].disabled
        }
        if (change.disable !== undefined && (!preserveDisabled || change.disable === true))
          entries[index].disabled = change.disable
        if (change.description) entries[index].description = change.description
      }
    } else if (change.insert !== false && !change.key.includes('*')) {
      entries.push({
        name: change.key,
        value: String(value ?? ''),
        ...(type ? { type } : {}),
        ...(change.disable ? { disabled: true } : {}),
        ...(change.description ? { description: change.description } : {})
      })
    }
  }
  return entries
}
