import type { PortmanCollection } from '../../core/model'
import { orderedReplacements } from '../../core/replacements'

// Raw replacements operate on serialized output, including property names.
export function replaceOutput<T>(data: T, collection: PortmanCollection): T {
  const rules = orderedReplacements(collection)
  if (!rules.length) return data
  let serialized = JSON.stringify(data)
  for (const { searchFor, replaceWith } of rules) {
    if (!searchFor) continue
    const search = JSON.stringify(searchFor).slice(1, -1)
    const replacement = JSON.stringify(replaceWith).slice(1, -1)
    serialized = serialized.split(search).join(replacement)
  }
  return JSON.parse(serialized) as T
}
