import type { PortmanConfig } from '../../../types'
import type { PortmanCollection, PortmanOperation } from '../model'
import type { Selector } from '../selectors'
import type { createVariationBuilder } from './createVariationBuilder'

export function generateVariations(
  result: PortmanCollection,
  config: PortmanConfig,
  select: (selector: Selector) => PortmanOperation[],
  expandVariation: ReturnType<typeof createVariationBuilder>
): void {
  const tests = config.tests
  let variationRoot: any
  let variationRootIndex = -1
  const variationGroups = new Map<any, { folder: any; path: number[] }>()
  for (const setting of tests?.variationTests || [])
    for (const base of select(setting)) {
      result.collection.items ||= []
      if (!variationRoot) {
        variationRoot = { info: { name: 'Variation Tests', type: 'folder' }, items: [] }
        variationRootIndex = result.collection.items.push(variationRoot) - 1
      }
      let parent: any = result.collection
      for (const index of base.itemPath.slice(0, -1)) parent = parent.items[index]
      let folder = variationRoot
      let folderPath = [variationRootIndex]
      {
        let group = variationGroups.get(parent)
        if (!group) {
          const child = {
            info: {
              name: (parent.info?.name || result.metadata.name) + ' Variations',
              type: 'folder'
            },
            items: []
          }
          group = {
            folder: child,
            path: [variationRootIndex, variationRoot.items.push(child) - 1]
          }
          variationGroups.set(parent, group)
        }
        folder = group.folder
        folderPath = group.path
      }
      for (const variation of setting.variations || [])
        expandVariation(base, variation, folder, folderPath, setting)
    }
}
