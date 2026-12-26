import type { ContentTestConfig } from '../../../types'
import type { PortmanOperation } from '../model'
import { checkResponseBodyContent } from './checkResponseBodyContent'
import { checkResponseHeaderContent } from './checkResponseHeaderContent'

export function applyContentChecks(
  op: PortmanOperation,
  settings: Pick<ContentTestConfig, 'responseBodyTests' | 'responseHeaderTests'>[]
): void {
  for (const setting of settings)
    for (const test of setting.responseBodyTests || []) checkResponseBodyContent(op, test)
  for (const setting of settings)
    for (const test of setting.responseHeaderTests || []) checkResponseHeaderContent(op, test)
}
