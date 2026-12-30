import type { OverwriteRequestConfig } from '../../../types'
import type { HttpDetails } from '../openCollectionTypes'
import { updateEntries } from './overwriteValues'

export function overwriteRequestQueryParams(
  http: HttpDetails,
  setting: OverwriteRequestConfig['overwriteRequestQueryParams'],
  expandValue: (value: any) => any
): NonNullable<HttpDetails['params']> {
  const entries = http.params || []
  const consumed = new Set<object>()
  for (const change of setting || []) {
    if (change.remove || change.key.includes('*')) {
      updateEntries(expandValue, entries, [change], 'query')
      continue
    }
    // Repeated query keys are separate values. Match each overwrite to the
    // next unused occurrence, and insert additional values when requested.
    const entry = entries.find(p => p.type === 'query' && p.name === change.key && !consumed.has(p))
    if (entry) {
      updateEntries(expandValue, [entry], [change], 'query')
      consumed.add(entry)
    } else {
      const added: typeof entries = []
      updateEntries(expandValue, added, [change], 'query')
      for (const value of added) {
        entries.push(value)
        consumed.add(value)
      }
    }
  }
  return entries
}
