import { operationFor, resolveReference } from '../../utils/openapiReferences'
import type { PortmanConfig, VariationConfig } from '../../../types'
import { matchWildcard } from '../../../utils'
import { clone, requestAt, stableId } from '../model'
import type { OpenApiDocument, PortmanCollection, PortmanOperation } from '../model'
import { fuzzCases } from '../fuzz'
import { applyOverwrites } from '../overwrites'
import {
  applyMediaPreferences,
  contractAssertions,
  responseFor,
  warnContractSelection
} from '../checks/contractChecks'
import { applyContentChecks } from '../checks/applyContentChecks'
import { addVariables } from '../variables/assignVariables'
import { normalizeOperationScripts, readScript } from '../scripts'

export type VariationBuilder = (
  base: PortmanOperation,
  variation: VariationConfig,
  folder: any,
  folderPath: number[],
  defaults: { openApiRequest?: string; openApiResponse?: string },
  integration?: boolean
) => void

export function createVariationBuilder(
  result: PortmanCollection,
  config: PortmanConfig,
  document?: OpenApiDocument
): VariationBuilder {
  const addVariation = (
    base: PortmanOperation,
    variation: VariationConfig,
    folder: any,
    folderPath: number[],
    defaults: { openApiRequest?: string; openApiResponse?: string } = {},
    integration = false
  ) => {
    if (variation.fuzzing?.length && !base.source) {
      throw new Error('An OpenAPI operation reference is required for fuzzing: ' + base.requestId)
    }
    if (variation.fuzzing?.length && base.source) {
      const pathItem = (document as any)?.paths?.[base.source.path]
      const operation = operationFor(document, base.source)
      for (const fuzz of fuzzCases(
        variation,
        operation,
        pathItem,
        requestAt(result.collection, base.itemPath).http,
        document,
        message =>
          (result.metadata.issues ||= []).push({
            severity: 'warning',
            capability: 'fuzz-size',
            requestId: base.requestId,
            message
          })
      )) {
        const overwrites = Array.isArray(variation.overwrites)
          ? variation.overwrites
          : variation.overwrites
            ? [variation.overwrites]
            : []
        addVariation(
          base,
          {
            ...variation,
            name: variation.name + '][' + fuzz.name,
            fuzzing: [],
            overwrites: [...overwrites, fuzz.overwrite]
          },
          folder,
          folderPath,
          defaults,
          integration
        )
      }
      return
    }
    const item = clone(requestAt(result.collection, base.itemPath))
    item.info ||= {}
    item.info.name = integration
      ? variation.name
      : (item.info.name || base.source?.operationId || base.requestId) + '[' + variation.name + ']'
    const itemPath = [...folderPath, folder.items.length]
    folder.items.push(item)
    const op: PortmanOperation = {
      requestId: stableId('variation_', [
        base.requestId,
        variation.name,
        variation.openApiRequest,
        variation.openApiResponse
      ]),
      itemPath,
      source: base.source,
      ...(base.runtimeAuth ? { runtimeAuth: clone(base.runtimeAuth) } : {}),
      ...(base.disableAuth ? { disableAuth: true } : {}),
      ...(base.inheritedAuth ? { inheritedAuth: true } : {}),
      ...(base.pathVariableOverrides
        ? { pathVariableOverrides: [...base.pathVariableOverrides] }
        : {}),
      assertions: [],
      variableAssignments: [],
      scripts: [],
      ...(base.savedResponses ? { savedResponses: clone(base.savedResponses) } : {})
    }
    const baseId = op.requestId
    let occurrence = 1
    while (result.operations[op.requestId]) op.requestId = baseId + '_' + ++occurrence
    result.operations[op.requestId] = op
    const preferences = {
      openApiRequest: variation.openApiRequest || defaults.openApiRequest,
      openApiResponse: variation.openApiResponse || defaults.openApiResponse
    }
    // Select media before applying overwrites, since selecting a request
    // example can replace the entire body.
    applyMediaPreferences(result, op, preferences, document)
    const contractTests = (variation.tests?.contractTests || []).map(test => ({
      ...preferences,
      ...test
    }))
    for (const test of contractTests) applyMediaPreferences(result, op, test, document)
    for (const overwrite of Array.isArray(variation.overwrites)
      ? variation.overwrites
      : variation.overwrites
        ? [variation.overwrites]
        : [])
      applyOverwrites(result, op, overwrite, document, config.globals?.variableCasing)
    for (const test of contractTests) contractAssertions(op, test, document)
    const contentTests = [variation.tests || {}, ...(variation.tests?.contentTests || [])]
    applyContentChecks(op, contentTests)
    for (const setting of variation.assignVariables || [])
      addVariables(op, setting.collectionVariables, config.globals?.variableCasing, document)
    for (const setting of [
      ...(variation.extendTests || []),
      ...(variation.tests?.extendTests || [])
    ])
      for (const code of setting.tests || [])
        op.scripts.push({
          runtime: 'postman',
          phase: 'tests',
          code: readScript(code),
          overwrite: setting.overwrite,
          prepend: setting.append === false
        })
    for (const setting of normalizeOperationScripts(
      variation.operationScripts,
      variation.operationPreRequestScripts
    ))
      op.scripts.push(...setting.scripts)
  }
  const expandVariation = (
    base: PortmanOperation,
    variation: VariationConfig,
    folder: any,
    folderPath: number[],
    defaults: { openApiRequest?: string; openApiResponse?: string },
    integration = false
  ) => {
    const source = base.source
    const operation = operationFor(document, source)
    const request = variation.openApiRequest || defaults.openApiRequest
    const response = variation.openApiResponse || defaults.openApiResponse
    // Like the legacy writer, omit variations targeting a response absent
    // from the operation instead of failing the entire collection.
    if (response && !responseFor(operation, { openApiResponse: response }, document)) {
      warnContractSelection(result, base, 'No matching OpenAPI response for variation: ' + response)
      return
    }
    const requestMatches = request?.includes('*')
      ? Object.keys(operation?.requestBody?.content || {}).filter(type =>
          matchWildcard(type, request)
        )
      : []
    const [code, media] = (response || '').split('::')
    const responses = operation?.responses || {}
    const codes = code.includes('*')
      ? Object.keys(responses).filter(key => matchWildcard(key, code))
      : [code]
    const selectedCodes = codes.length ? codes : [code]
    for (const selectedRequest of requestMatches.length ? requestMatches : [request]) {
      for (const selectedCode of selectedCodes) {
        const selectedResponse = resolveReference<any>(responses[selectedCode], document)
        const types = media?.includes('*')
          ? Object.keys(selectedResponse?.content || {}).filter(type => matchWildcard(type, media))
          : []
        const selectedTypes = types.length ? types : [media]
        for (const selectedType of selectedTypes) {
          const suffix =
            (selectedCodes.length > 1 ? '[' + selectedCode + ']' : '') +
            (requestMatches.length > 1 ? '[' + selectedRequest + ']' : '') +
            (selectedTypes.length > 1 ? '[' + selectedType + ']' : '')
          addVariation(
            base,
            {
              ...variation,
              name: variation.name + (suffix ? '][' + suffix.slice(1, -1) : ''),
              openApiRequest: selectedRequest,
              openApiResponse: selectedCode + (selectedType ? '::' + selectedType : '') || undefined
            },
            folder,
            folderPath,
            defaults,
            integration
          )
        }
      }
    }
  }
  return expandVariation
}
