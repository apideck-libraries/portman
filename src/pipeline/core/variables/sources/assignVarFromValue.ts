import type { CollectionVariableConfig } from '../../../../types'
import type { OpenApiDocument, PortmanOperation } from '../../model'
import { addVariableAssignment } from '../addVariableAssignment'

export function assignVarFromValue(
  op: PortmanOperation,
  variable: CollectionVariableConfig,
  fixedIndex: number,
  casing?: string,
  document?: OpenApiDocument
): void {
  if (variable.value === undefined) return
  addVariableAssignment(op, variable, 'value', undefined, fixedIndex, casing, document)
}
