import type { CollectionVariableConfig } from '../../../types'
import type { OpenApiDocument, PortmanOperation } from '../model'
import { assignVarFromRequestBody } from './sources/assignVarFromRequestBody'
import { assignVarFromResponseBody } from './sources/assignVarFromResponseBody'
import { assignVarFromResponseHeader } from './sources/assignVarFromResponseHeader'
import { assignVarFromValue } from './sources/assignVarFromValue'

export function addVariables(
  op: PortmanOperation,
  variables: CollectionVariableConfig[],
  casing?: string,
  document?: OpenApiDocument,
  fixedIndex = 0
): number {
  for (const variable of variables) {
    assignVarFromRequestBody(op, variable, fixedIndex, casing, document)
    assignVarFromResponseBody(op, variable, fixedIndex, casing, document)
    assignVarFromResponseHeader(op, variable, fixedIndex, casing, document)
    if (variable.value !== undefined) fixedIndex++
    assignVarFromValue(op, variable, fixedIndex, casing, document)
  }
  return fixedIndex
}
