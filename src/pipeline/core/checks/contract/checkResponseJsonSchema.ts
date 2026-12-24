import type { ContractTestConfig } from '../../../../types'
import { clone } from '../../model'
import type { PortmanOperation } from '../../model'
import { addContractCheck } from './addContractCheck'

function withAdditionalProperties(schema: any, allowed: boolean): any {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return schema
  const result = { ...schema }
  if (result.type === 'object' || (Array.isArray(result.type) && result.type.includes('object'))) {
    result.additionalProperties = allowed
  }
  for (const key of [
    'properties',
    'patternProperties',
    'definitions',
    '$defs',
    'dependentSchemas'
  ]) {
    if (result[key] && typeof result[key] === 'object') {
      result[key] = Object.fromEntries(
        Object.entries(result[key]).map(([name, child]) => [
          name,
          withAdditionalProperties(child, allowed)
        ])
      )
    }
  }
  for (const key of ['items', 'additionalProperties', 'contains', 'not', 'if', 'then', 'else']) {
    if (Array.isArray(result[key]))
      result[key] = result[key].map(child => withAdditionalProperties(child, allowed))
    else if (result[key] && typeof result[key] === 'object')
      result[key] = withAdditionalProperties(result[key], allowed)
  }
  for (const key of ['allOf', 'anyOf', 'oneOf', 'prefixItems']) {
    if (Array.isArray(result[key]))
      result[key] = result[key].map(child => withAdditionalProperties(child, allowed))
  }
  return result
}

// Circular references remain in the document when they are ignored during parsing.
function hasUnresolvedReference(root: any): boolean {
  const seen = new Set<object>()
  const visit = (value: any): boolean => {
    if (!value || typeof value !== 'object' || seen.has(value)) return false
    seen.add(value)
    if (typeof value.$ref === 'string') {
      const target = value.$ref.startsWith('#/')
        ? value.$ref
            .slice(2)
            .split('/')
            .reduce(
              (node: any, part: string) => node?.[part.replace(/~1/g, '/').replace(/~0/g, '~')],
              root
            )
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
