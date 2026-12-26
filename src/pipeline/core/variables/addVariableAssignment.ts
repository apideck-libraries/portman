import { operationFor } from '../../utils/openapiReferences'
import type { CollectionVariableConfig } from '../../../types'
import { hasTpl, parseTpl } from '../../../utils'
import type { OpenApiDocument, PortmanOperation, VariableAssignment } from '../model'

export function addVariableAssignment(
  op: PortmanOperation,
  variable: CollectionVariableConfig,
  source: VariableAssignment['source'],
  rawPath: string | undefined,
  fixedIndex: number,
  casing?: string,
  document?: OpenApiDocument
): void {
  const ref = op.source && op.source.method + '::' + op.source.path
  const operation = {
    id: op.source?.operationId,
    path: op.source?.path,
    method: op.source?.method.toLowerCase(),
    pathRef: ref,
    tags: op.source && operationFor(document, op.source)?.tags
  }
  const path =
    rawPath && hasTpl(rawPath)
      ? parseTpl({
          template: rawPath,
          oaOperation: operation as any,
          options: { casing, caseOnlyExpressions: true }
        })
      : rawPath
  const varProp = path || '-var-' + fixedIndex
  const template = (value?: string) =>
    parseTpl({
      template: value,
      oaOperation: operation as any,
      dynamicValues: {
        opsRef: op.source?.operationId || ref || op.requestId,
        varProp,
        nameProp: path ? (path.startsWith('[') ? path : '.' + path) : ''
      },
      options: { casing }
    })
  const name = variable.name && !hasTpl(variable.name) ? variable.name : template(variable.name)
  const value =
    typeof variable.value === 'string' && hasTpl(variable.value)
      ? template(variable.value)
      : variable.value
  op.variableAssignments.push({ name, source, path, value })
}
