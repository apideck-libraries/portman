import type { OverwriteRequestConfig } from '../../../types'
import type { HttpDetails } from '../openCollectionTypes'

export function overwriteRequestBaseUrl(
  http: HttpDetails,
  setting: OverwriteRequestConfig['overwriteRequestBaseUrl']
): void {
  if (setting?.overwrite !== false && setting?.value && http.url) {
    http.url = http.url.replace(/^\{\{baseUrl\}\}|^https?:\/\/[^/]+/, setting?.value)
  }
}
