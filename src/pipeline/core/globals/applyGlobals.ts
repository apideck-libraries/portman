import type { PortmanConfig } from '../../../types'
import { clone, requestAt } from '../model'
import type { PortmanCollection, PortmanOperation } from '../model'
import { applyAuthVariableCasing } from './applyAuthVariableCasing'
import { applyCollectionVariables } from './applyCollectionVariables'
import { applyCollectionSecurity } from './applyCollectionSecurity'
import { applyValueReplacements } from './applyValueReplacements'

export function applyGlobals(
  result: PortmanCollection,
  operations: PortmanOperation[],
  config: PortmanConfig
): void {
  const globals = config.globals
  applyCollectionVariables(result, globals)
  applyCollectionSecurity(result, operations, globals)
  applyAuthVariableCasing(
    result,
    operations,
    globals?.variableCasing,
    !!globals?.securityOverwrites && Object.keys(globals.securityOverwrites).length > 0
  )
  applyValueReplacements(result, operations, globals)
  if (globals?.stripResponseExamples) {
    for (const op of operations) delete requestAt(result.collection, op.itemPath).examples
  }
  if (globals?.rawReplacements?.length)
    result.metadata.rawReplacements = clone(globals.rawReplacements)
  if (globals?.portmanReplacements?.length) {
    result.metadata.replacements = clone(globals.portmanReplacements)
  }
}
