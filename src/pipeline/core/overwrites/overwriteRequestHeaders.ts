import type { OverwriteRequestConfig } from '../../../types'
import type { HttpDetails } from '../openCollectionTypes'
import { updateEntries } from './overwriteValues'

export function overwriteRequestHeaders(
  http: HttpDetails,
  setting: OverwriteRequestConfig['overwriteRequestHeaders'],
  expandValue: (value: any) => any
): void {
  if (setting) http.headers = updateEntries(expandValue, http.headers || [], setting)
}
