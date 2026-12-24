import type { CollectionVariableConfig } from '../../../types'
import { hasTpl, parseTpl } from '../../../utils'
import type { OpenApiDocument, PortmanOperation } from '../model'

export function addVariables(
  op: PortmanOperation,
  variables: CollectionVariableConfig[],
  casing?: string,
  document?: OpenApiDocument
): void {
  let fixedIndex = 0
  for (const v of variables) {
    const source = v.responseBodyProp
      ? 'response.body'
      : v.responseHeaderProp
        ? 'response.header'
        : v.requestBodyProp
          ? 'request.body'
          : 'value'
    const rawPath = v.responseBodyProp || v.responseHeaderProp || v.requestBodyProp
    const ref = op.source && op.source.method + '::' + op.source.path
    const operation = {
      id: op.source?.operationId,
      path: op.source?.path,
      method: op.source?.method.toLowerCase(),
      pathRef: ref,
      tags:
        op.source &&
        (document as any)?.paths?.[op.source.path]?.[op.source.method.toLowerCase()]?.tags
    }
    const path =
      rawPath && hasTpl(rawPath)
        ? parseTpl({
            template: rawPath,
            oaOperation: operation as any,
            options: { casing, caseOnlyExpressions: true }
          })
        : rawPath
    const varProp = path || '-var-' + ++fixedIndex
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
    const name = v.name && !hasTpl(v.name) ? v.name : template(v.name)
    const value = typeof v.value === 'string' && hasTpl(v.value) ? template(v.value) : v.value
    op.variableAssignments.push({ name, source, path, value })
  }
}
