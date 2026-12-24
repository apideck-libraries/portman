import fs from '../../../utils/filesystem'
import path from 'path'
import YAML from 'yaml'
import type { OpenCollection } from '@opencollection/types'
import { clone } from '../../core/model'

function safeName(name: string): string {
  // oxlint-disable-next-line eslint/no-control-regex
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '_') || 'request'
}

export function writeOpenCollection(
  collection: OpenCollection,
  destination: string,
  layout: 'bundled' | 'directory'
): void {
  if (layout === 'bundled') {
    fs.outputFileSync(destination, YAML.stringify({ ...collection, bundled: true }))
    return
  }
  if (fs.existsSync(destination) && fs.readdirSync(destination).length)
    throw new Error('OpenCollection output directory must be empty: ' + destination)
  fs.ensureDirSync(destination)
  const { items, ...root } = clone(collection)
  const environments = root.config?.environments || []
  if (root.config) delete root.config.environments
  for (const environment of environments) {
    fs.outputFileSync(
      path.join(destination, 'environments', safeName(environment.name) + '.yml'),
      YAML.stringify(environment)
    )
  }
  fs.outputFileSync(
    path.join(destination, 'opencollection.yml'),
    YAML.stringify({ ...root, bundled: false })
  )
  const writeItems = (entries: any[] = [], dir: string): void => {
    const used = new Set(['folder', 'opencollection'])
    for (const entry of entries) {
      const base = safeName(entry.info?.name || 'request')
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
