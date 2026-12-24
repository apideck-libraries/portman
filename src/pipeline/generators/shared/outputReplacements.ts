import type { PortmanCollection } from '../../core/model'
import { orderedReplacements, replaceValues } from '../../core/replacements'

export function replaceOutput<T>(data: T, collection: PortmanCollection): T {
  return replaceValues(data, orderedReplacements(collection))
}
