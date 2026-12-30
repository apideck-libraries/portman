import type { OverwriteRequestConfig } from '../../../types'
import type { HttpDetails } from '../openCollectionTypes'
import { updateEntries } from './overwriteValues'

export function overwriteRequestPathVariables(
  http: HttpDetails,
  params: NonNullable<HttpDetails['params']>,
  setting: OverwriteRequestConfig['overwriteRequestPathVariables'],
  expandValue: (value: any) => any
): void {
  for (const change of setting || []) {
    const exists = params.some(p => p.type === 'path' && p.name === change.key)
    const escaped = change.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const segment = new RegExp('/(?::' + escaped + '|\\{' + escaped + '\\})(?=/|[?#]|$)', 'g')
    if (change.remove && http.url) http.url = http.url.replace(segment, '')
    else if (!exists && change.insert !== false && http.url && !segment.test(http.url)) {
      const suffix = http.url.search(/[?#]/)
      const index = suffix < 0 ? http.url.length : suffix
      http.url =
        http.url.slice(0, index).replace(/\/$/, '') + '/:' + change.key + http.url.slice(index)
    }
    updateEntries(expandValue, params, [change], 'path')
  }
}
