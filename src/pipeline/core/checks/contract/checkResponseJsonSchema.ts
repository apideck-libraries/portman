import { withAdditionalProperties } from '../../../../utils/jsonSchemaAdditionalProperties'
import { embedRefDefinitions } from '../../../../utils/embedRefDefinitions'
import type { ContractTestConfig } from '../../../../types'
import { clone } from '../../model'
import type { OpenApiDocument, PortmanOperation } from '../../model'
import { addContractCheck } from './addContractCheck'

export function checkResponseJsonSchema(
  op: PortmanOperation,
  setting: ContractTestConfig,
  inputSchema: unknown,
  document?: OpenApiDocument
): void {
  if (!inputSchema) return
  // The loader retains circular references. Embed them in the assertion so
  // each output runtime can validate the schema without the OpenAPI document.
  const embedded = embedRefDefinitions(
    clone(inputSchema),
    (document || inputSchema) as Record<string, unknown>
  )
  let schema = embedded.schema
  if (setting.schemaValidation?.additionalProperties !== undefined)
    schema = withAdditionalProperties(
      schema,
      setting.schemaValidation.additionalProperties,
      message => {
        const location = op.source
          ? `${op.source.method.toUpperCase()} ${op.source.path}`
          : op.requestId
        console.warn(`${message} [${location}]`)
      }
    )
  if (!embedded.resolved) {
    if (setting.schemaValidation?.enabled)
      op.skippedSchemaValidation = 'response is not being validated against your spec!'
  } else
    addContractCheck(op, setting.schemaValidation, {
      type: 'json-schema',
      name: 'Schema is valid',
      schema
    })
}
