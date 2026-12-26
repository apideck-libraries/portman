import type { OverwriteRequestConfig } from '../../../types'
import type { HttpDetails } from '../openCollectionTypes'

export function overwriteRequestBaseUrl(
  http: HttpDetails,
  setting: OverwriteRequestConfig['overwriteRequestBaseUrl']
): void {
  if (!setting || !http.url) return
  const base = /^(?:\{\{baseUrl\}\}|https?:\/\/[^/?#]+)/i
  if (setting.remove) {
    http.url = http.url.replace(base, '')
  } else if (setting.value !== undefined) {
    http.url = http.url.replace(base, original =>
      setting.overwrite === false ? original + setting.value : setting.value!
    )
  }
}
