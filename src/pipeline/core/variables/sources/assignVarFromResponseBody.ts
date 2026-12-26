import type { CollectionVariableConfig } from '../../../../types'
import type { OpenApiDocument, PortmanOperation } from '../../model'
import { addVariableAssignment } from '../addVariableAssignment'

export function assignVarFromResponseBody(
  op: PortmanOperation,
  variable: CollectionVariableConfig,
  fixedIndex: number,
  casing?: string,
  document?: OpenApiDocument
): void {
  if (!variable.responseBodyProp) return
  addVariableAssignment(
    op,
    variable,
    'response.body',
    variable.responseBodyProp,
    fixedIndex,
    casing,
    document
  )
}
