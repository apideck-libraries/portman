import type { CollectionVariableConfig } from '../../../../types'
import type { OpenApiDocument, PortmanOperation } from '../../model'
import { addVariableAssignment } from '../addVariableAssignment'

export function assignVarFromResponseHeader(
  op: PortmanOperation,
  variable: CollectionVariableConfig,
  fixedIndex: number,
  casing?: string,
  document?: OpenApiDocument
): void {
  if (!variable.responseHeaderProp) return
  addVariableAssignment(
    op,
    variable,
    'response.header',
    variable.responseHeaderProp,
    fixedIndex,
    casing,
    document
  )
}
