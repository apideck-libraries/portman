import type { PortmanConfig } from '../../types'
import { clone, requestAt } from './model'
import type { OpenApiDocument, PortmanCollection } from './model'
import { selectOperations } from './selectOperations'
import type { Selector } from './selectors'
import { applyOverwrites } from './overwrites'
import { applyMediaPreferences, contractAssertions, responseFor } from './checks/contractChecks'
import { checkResponseBodyContent } from './checks/checkResponseBodyContent'
import { checkResponseHeaderContent } from './checks/checkResponseHeaderContent'
import { addVariables } from './variables/assignVariables'
import { readScript } from './scripts'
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
  for (const setting of config.overwrites || [])
    for (const op of select(setting))
      applyOverwrites(result, op, setting, document, config.globals?.variableCasing)
  if (includeTests) {
    for (const setting of tests?.contractTests || [])
      for (const op of select(setting)) {
        const source = op.source
        const operation =
          source && (document as any)?.paths?.[source.path]?.[source.method.toLowerCase()]
        if (setting.openApiOperation?.includes('*') && !responseFor(operation, setting, document)) {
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
    for (const setting of tests?.contentTests || [])
      for (const op of select(setting)) {
        applyMediaPreferences(result, op, setting, document)
        if (setting.responseBodyTests || setting.responseHeaderTests) op.hasContractTests = true
        for (const t of setting.responseBodyTests || []) checkResponseBodyContent(op, t)
        for (const t of setting.responseHeaderTests || []) checkResponseHeaderContent(op, t)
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
      for (const code of setting.scripts || [])
        op.scripts.push({ runtime: 'postman', phase: 'before-request', code: readScript(code) })
    }
  applyGlobals(result, operations, config)
  if (includeTests) {
    const expandVariation = createVariationBuilder(result, config, document)
    generateVariations(result, config, select, expandVariation)
    generateIntegrations(result, operations, config, expandVariation)
  }
  const globals = config.globals
  orderCollection(result, globals)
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
