import { operationFor } from '../utils/openapiReferences'
import type { PortmanConfig } from '../../types'
import { clone, requestAt } from './model'
import type { OpenApiDocument, PortmanCollection } from './model'
import { selectOperations } from './selectOperations'
import type { Selector } from './selectors'
import { applyOverwrites } from './overwrites'
import { applyMediaPreferences, contractAssertions, responseFor } from './checks/contractChecks'
import { applyContentChecks } from './checks/applyContentChecks'
import { addVariables } from './variables/assignVariables'
import { addPreRequestScripts, readScript } from './scripts'
import { applyGlobals } from './globals/applyGlobals'
import { orderCollection } from './globals/orderCollection'
import { createVariationBuilder } from './variations/createVariationBuilder'
import { generateVariations } from './variations/generateVariations'
import { generateIntegrations } from './integrations/generateIntegrations'

export function enrichCollection(
  input: PortmanCollection,
  config: PortmanConfig,
  document?: OpenApiDocument,
  includeTests = true
): PortmanCollection {
  const result = clone(input)
  const tests = config.tests
  if (
    includeTests &&
    (tests?.contractTests?.length ||
      tests?.variationTests?.length ||
      tests?.integrationTests?.length) &&
    !document
  ) {
    throw new Error('OpenAPI is required for contract tests, variations and integration tests')
  }
  const operations = Object.values(result.operations)
  const originalAssertionCounts = new Map(
    operations.map(op => [op.requestId, op.assertions.length])
  )
  const select = (s: Selector) => selectOperations(result, operations, s)
  if (includeTests) {
    for (const setting of tests?.contractTests || []) {
      const selected = select(setting)
      const multiple = selected.length > 1 || !!setting.openApiOperation?.includes('*')
      for (const op of selected) {
        const source = op.source
        const operation = operationFor(document, source)
        const response = responseFor(operation, setting, document)
        const requestedMedia = setting.openApiResponse?.split('::')[1]?.trim()
        if (multiple && (!response || (requestedMedia && !response.contentType))) {
          ;(result.metadata.issues ||= []).push({
            severity: 'warning',
            capability: 'contract-response',
            requestId: op.requestId,
            message: 'No matching OpenAPI response for ' + source?.method + ' ' + source?.path
          })
          continue
        }
        applyMediaPreferences(result, op, setting, document)
        contractAssertions(op, setting, document)
      }
    }
    for (const setting of tests?.contentTests || [])
      for (const op of select(setting)) {
        applyMediaPreferences(result, op, setting, document)
        if (setting.responseBodyTests || setting.responseHeaderTests) op.hasContractTests = true
        applyContentChecks(op, [setting])
      }
  }
  for (const setting of tests?.extendTests || [])
    for (const op of select(setting)) {
      if (setting.tests) op.hasContractTests = true
      if (setting.tests?.length)
        op.scripts.push({
          runtime: 'postman',
          phase: 'tests',
          code: setting.tests.map(readScript).join('\n'),
          prepend: setting.append === false,
          overwrite: setting.overwrite
        })
    }
  for (const setting of config.assignVariables || []) {
    let fixedIndex = 0
    for (const op of select(setting))
      fixedIndex = addVariables(
        op,
        setting.collectionVariables || [],
        config.globals?.variableCasing,
        document,
        fixedIndex
      )
  }
  for (const setting of config.operationPreRequestScripts || [])
    for (const op of select(setting)) {
      addPreRequestScripts(op, setting.scripts || [])
    }
  // Global value substitutions establish defaults. Explicit request
  // overwrites must remain the final values on the base requests.
  applyGlobals(result, operations, config)
  for (const setting of config.overwrites || [])
    for (const op of select(setting))
      applyOverwrites(result, op, setting, document, config.globals?.variableCasing)
  let integrationRoot: object | undefined
  if (includeTests) {
    const expandVariation = createVariationBuilder(result, config, document)
    generateVariations(result, config, select, expandVariation)
    integrationRoot = generateIntegrations(result, operations, config, expandVariation)
  }
  const globals = config.globals
  orderCollection(result, globals, integrationRoot)
  const separator = globals?.separatorSymbol ?? '::'
  for (const op of Object.values(result.operations)) {
    const http = requestAt(result.collection, op.itemPath).http!
    const method = (op.source?.method || http.method || 'GET').toUpperCase()
    const path = (
      op.source?.path ||
      (http.url || '/').replace(/^\{\{[^}]+\}\}|^https?:\/\/[^/]+/i, '').split(/[?#]/)[0] ||
      '/'
    ).replace(/\{([^{}]+)\}/g, ':$1')
    const target = '[' + method + ']' + separator + path
    const prefix = target + ' - '
    if (op.skippedSchemaValidation)
      op.skippedSchemaValidation = target + ' ' + op.skippedSchemaValidation
    for (const assertion of op.assertions.slice(originalAssertionCounts.get(op.requestId) || 0))
      assertion.name = prefix + assertion.name
  }
  return result
}
