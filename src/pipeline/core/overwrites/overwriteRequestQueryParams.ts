import type { OverwriteRequestConfig } from '../../../types'
import type { HttpDetails } from '../openCollectionTypes'
import { updateEntries } from './overwriteValues'

export function overwriteRequestQueryParams(
  http: HttpDetails,
  setting: OverwriteRequestConfig['overwriteRequestQueryParams'],
  expandValue: (value: any) => any
): NonNullable<HttpDetails['params']> {
  return updateEntries(expandValue, http.params || [], setting, 'query')
}
