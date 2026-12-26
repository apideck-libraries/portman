import type { PortmanConfig } from '../../../types'
import type { PortmanCollection, PortmanOperation } from '../model'
import type { createVariationBuilder } from '../variations/createVariationBuilder'

export function generateIntegrations(
  result: PortmanCollection,
  operations: PortmanOperation[],
  config: PortmanConfig,
  expandVariation: ReturnType<typeof createVariationBuilder>
): object | undefined {
  const tests = config.tests
  let integrationRoot: any
  let integrationRootIndex = -1
  for (const setting of tests?.integrationTests || []) {
    result.collection.items ||= []
    if (!integrationRoot) {
      integrationRoot = { info: { name: 'Integration Tests', type: 'folder' }, items: [] }
      integrationRootIndex = result.collection.items.push(integrationRoot) - 1
    }
    const folder = { info: { name: setting.name, type: 'folder' as const }, items: [] as any[] }
    const index = integrationRoot.items.push(folder) - 1
    for (const operation of setting.operations || []) {
      const base = operations.find(op => op.source?.operationId === operation.openApiOperationId)
      if (!base) throw new Error('Unknown integration operation: ' + operation.openApiOperationId)
      for (const variation of operation.variations || [])
        expandVariation(base, variation, folder, [integrationRootIndex, index], operation, true)
    }
  }
  return integrationRoot
}
