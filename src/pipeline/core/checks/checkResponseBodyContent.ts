import type { ResponseBodyTest } from '../../../types'
import type { PortmanOperation } from '../model'
import { contentAssertions } from './contentChecks'

export function checkResponseBodyContent(op: PortmanOperation, check: ResponseBodyTest): void {
  contentAssertions(op, check, 'body')
}
