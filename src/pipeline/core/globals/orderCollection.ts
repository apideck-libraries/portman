import type { PortmanConfig } from '../../../types'
import { matchPath } from '../../../utils'
import { requestAt } from '../model'
import type { PortmanCollection } from '../model'

export function orderCollection(
  result: PortmanCollection,
  globals: PortmanConfig['globals'],
  preserveSequenceWithin?: object
): void {
  if (globals?.orderOfOperations?.length || globals?.orderOfFolders?.length) {
    const identities = new Map(
      Object.values(result.operations).map(op => [requestAt(result.collection, op.itemPath), op])
    )
    const rank = (item: any): number => {
      const op = identities.get(item)
      const source = op?.source
      if (source) {
        const index =
          globals?.orderOfOperations?.findIndex(pattern => {
            const [method, path] = pattern.split('::')
            return (
              !!path &&
              (method === '*' ||
                method === source.method ||
                (!source.additional && method.toUpperCase() === source.method)) &&
              matchPath(path, source.path)
            )
          }) ?? -1
        return index < 0 ? Number.MAX_SAFE_INTEGER : index
      }
      const index = globals?.orderOfFolders?.indexOf(item.info?.name) ?? -1
      return index < 0 ? Number.MAX_SAFE_INTEGER : index
    }
    const sort = (items: any[] = []): void => {
      items.sort((a, b) => {
        if (globals?.orderOfFolders?.length && !!a.items !== !!b.items) return a.items ? -1 : 1
        return rank(a) - rank(b)
      })
      // Integration requests form an ordered flow. Sorting inside it can
      // run a dependent read before the request that creates its variables.
      for (const item of items) if (item.items && item !== preserveSequenceWithin) sort(item.items)
    }
    sort(result.collection.items)
    const update = (items: any[] = [], parent: number[] = []): void =>
      items.forEach((item, index) => {
        const location = [...parent, index]
        const op = identities.get(item)
        if (op) op.itemPath = location
        if (item.items) update(item.items, location)
      })
    update(result.collection.items)
  }
}
