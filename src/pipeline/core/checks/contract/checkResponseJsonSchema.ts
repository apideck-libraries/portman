import { withAdditionalProperties } from '../../../../utils/jsonSchemaAdditionalProperties'
import { resolveRef } from '../../../utils/openapiReferences'
import type { ContractTestConfig } from '../../../../types'
import { clone } from '../../model'
import type { PortmanOperation } from '../../model'
import { addContractCheck } from './addContractCheck'

// Circular references remain in the document when they are ignored during parsing.
function hasUnresolvedReference(root: any): boolean {
  const seen = new Set<object>()
  const visit = (value: any): boolean => {
    if (!value || typeof value !== 'object' || seen.has(value)) return false
    seen.add(value)
    if (typeof value.$ref === 'string') {
      const target = value.$ref.startsWith('#/')
        ? resolveRef<any>(root, value.$ref)
        : value.$ref === '#'
      if (!target) return true
    }
    return Object.values(value).some(visit)
  }
  return visit(root)
}

export function checkResponseJsonSchema(
  op: PortmanOperation,
  setting: ContractTestConfig,
  inputSchema: unknown
): void {
  if (!inputSchema) return
  let schema = clone(inputSchema)
  if (setting.schemaValidation?.additionalProperties !== undefined)
    schema = withAdditionalProperties(schema, setting.schemaValidation.additionalProperties)
  if (hasUnresolvedReference(schema)) {
    if (setting.schemaValidation?.enabled)
      op.skippedSchemaValidation = 'response is not being validated against your spec!'
  } else
    addContractCheck(op, setting.schemaValidation, {
      type: 'json-schema',
      name: 'Schema is valid',
      schema
    })
}
