import type { CollectionVariableConfig } from '../../../../types'
import type { OpenApiDocument, PortmanOperation } from '../../model'
import { addVariableAssignment } from '../addVariableAssignment'

export function assignVarFromRequestBody(
  op: PortmanOperation,
  variable: CollectionVariableConfig,
  fixedIndex: number,
  casing?: string,
  document?: OpenApiDocument
): void {
  if (!variable.requestBodyProp) return
  addVariableAssignment(
    op,
    variable,
    'request.body',
    variable.requestBodyProp,
    fixedIndex,
    casing,
    document
  )
}
