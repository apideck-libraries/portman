import fs from '../../../utils/filesystem'
import path from 'path'
import YAML from 'yaml'
import type { OpenCollection } from '@opencollection/types'
import { clone } from '../../core/model'
import { safeFileSegment } from '../../utils/safeFileSegment'
import { writeDirectoryArtifact } from '../../utils/writeDirectoryArtifact'

export function writeOpenCollection(
  collection: OpenCollection,
  destination: string,
  layout: 'bundled' | 'directory'
): void {
  if (layout === 'bundled') {
    fs.outputFileSync(destination, YAML.stringify({ ...collection, bundled: true }))
    return
  }
  writeDirectoryArtifact(destination, 'OpenCollection', directory => {
    writeDirectory(collection, directory)
  })
}

function writeDirectory(collection: OpenCollection, destination: string): void {
  const { items, ...root } = clone(collection)
  const environments = root.config?.environments || []
  if (root.config) delete root.config.environments
  const environmentNames = new Set<string>()
  for (const environment of environments) {
    const base = safeFileSegment(environment.name)
    let name = base
    let index = 1
    while (environmentNames.has(name.toLowerCase())) name = base + '_' + index++
    environmentNames.add(name.toLowerCase())
    fs.outputFileSync(
      path.join(destination, 'environments', name + '.yml'),
      YAML.stringify(environment)
    )
  }
  fs.outputFileSync(
    path.join(destination, 'opencollection.yml'),
    YAML.stringify({ ...root, bundled: false })
  )
  const writeItems = (entries: any[] = [], dir: string): void => {
    const used = new Set(['folder', 'opencollection', 'environments'])
    for (const entry of entries) {
      const base = safeFileSegment(entry.info?.name || 'request')
      let name = base,
        index = 1
      while (used.has(name.toLowerCase())) name = base + '_' + index++
      used.add(name.toLowerCase())
      if (entry.items) {
        const folder = path.join(dir, name)
        const { items: nested, ...settings } = entry
        fs.outputFileSync(path.join(folder, 'folder.yml'), YAML.stringify(settings))
        writeItems(nested, folder)
      } else fs.outputFileSync(path.join(dir, name + '.yml'), YAML.stringify(entry))
    }
  }
  writeItems(items, destination)
}
