import fs from '../../utils/filesystem'
import path from 'path'
import type { OpenCollection } from '@opencollection/types'
import { ExportOptions, ExportResult, OutputPlugin, PortmanCollection } from '../core/model'
import { OpenCollectionPlugin } from './plugins'

export interface BrunoArtifact {
  files: Record<string, string>
}

// Keep Bruno's representation and serializers inside the output adapter.
const bruno: {
  openCollectionToBruno: (collection: OpenCollection) => any
  jsonToBruV2: (value: any) => string
  jsonToCollectionBru: (value: any) => string
  envJsonToBruV2: (value: any) => string
  // oxlint-disable-next-line typescript/no-var-requires
} = { ...require('@usebruno/converters'), ...require('@usebruno/lang') }

function safeSegment(name: string): string {
  // oxlint-disable-next-line eslint/no-control-regex
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '_') || 'request'
}

function combineScripts(collection: OpenCollection): void {
  const combine = (owner: any) => {
    if (!owner?.scripts) return
    const grouped = new Map<string, string[]>()
    for (const script of owner.scripts) {
      const codes = grouped.get(script.type) || []
      codes.push(script.code)
      grouped.set(script.type, codes)
    }
    owner.scripts = Array.from(grouped, ([type, codes]) => ({ type, code: codes.join('\n') }))
  }
  combine(collection.request)
  const visit = (items: any[] = []) => {
    for (const item of items) {
      combine(item.request)
      combine(item.runtime)
      if (item.items) visit(item.items)
    }
  }
  visit(collection.items)
}

export class BrunoPlugin implements OutputPlugin {
  export(input: PortmanCollection, options: ExportOptions): ExportResult {
    const rendered = new OpenCollectionPlugin().export(input, {
      ...options,
      format: 'opencollection'
    })
    const collection = rendered.data as OpenCollection
    // The converter accepts one script per phase. Preserve the order of generated and custom scripts.
    combineScripts(collection)
    const converted = bruno.openCollectionToBruno(collection)
    const files: Record<string, string> = {
      'bruno.json': JSON.stringify(converted.brunoConfig, null, 2) + '\n',
      'collection.bru': bruno.jsonToCollectionBru(converted.root)
    }
    for (const environment of converted.environments || []) {
      const base = safeSegment(environment.name)
      let name = base
      let index = 1
      while (files['environments/' + name + '.bru']) name = base + '_' + index++
      files['environments/' + name + '.bru'] = bruno.envJsonToBruV2(environment)
    }
    const visit = (items: any[] = [], prefix = ''): void => {
      const used = new Set(['folder', 'collection', 'bruno', 'environments'])
      for (const item of items) {
        const base = safeSegment(item.name || 'request')
        let name = base
        let index = 1
        while (used.has(name.toLowerCase())) name = base + '_' + index++
        used.add(name.toLowerCase())
        const location = prefix + name
        if (item.type === 'folder') {
          files[location + '/folder.bru'] = bruno.jsonToCollectionBru(item.root || {})
          visit(item.items, location + '/')
        } else if (item.type === 'http-request') {
          const request = item.request
          files[location + '.bru'] = bruno.jsonToBruV2({
            meta: {
              name: item.name,
              type: 'http',
              seq: item.seq || 1,
              tags: [...(item.tags || [])]
            },
            http: {
              method: request.method.toLowerCase(),
              url: request.url,
              auth: request.auth?.mode || 'none',
              body: request.body?.mode || 'none'
            },
            params: request.params,
            body: request.body,
            headers: request.headers,
            auth: request.auth,
            script: request.script,
            vars: request.vars,
            assertions: request.assertions,
            tests: request.tests,
            settings: item.settings || {},
            docs: request.docs
          })
        } else throw new Error('Unsupported Bruno item: ' + item.type)
      }
    }
    visit(converted.items)
    return { data: { files } satisfies BrunoArtifact, report: rendered.report }
  }
}

export function writeBrunoCollection(artifact: BrunoArtifact, destination: string): void {
  if (fs.existsSync(destination) && fs.readdirSync(destination).length)
    throw new Error('Bruno output directory must be empty: ' + destination)
  for (const file of Object.keys(artifact.files)) {
    if (path.isAbsolute(file) || path.win32.isAbsolute(file) || file.split(/[\\/]/).includes('..'))
      throw new Error('Invalid Bruno artifact path: ' + file)
  }
  for (const [file, content] of Object.entries(artifact.files)) {
    fs.outputFileSync(path.join(destination, file), content)
  }
}
