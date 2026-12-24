import type { ResponseHeaderTest } from '../../../types'
import type { PortmanOperation } from '../model'
import { contentAssertions } from './contentChecks'

export function checkResponseHeaderContent(op: PortmanOperation, check: ResponseHeaderTest): void {
  contentAssertions(op, check, 'header')
}
