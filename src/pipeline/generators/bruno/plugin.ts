import type { OpenCollection } from '@opencollection/types'
import { ExportOptions, ExportResult, OutputPlugin, PortmanCollection } from '../../core/model'
import { OpenCollectionPlugin } from '../opencollection'
import { writeBrunoCollection } from './write'
import type { OutputArtifact } from '../../core/model'
import { finish, newReport } from '../shared/render'
import { safeFileSegment } from '../../utils/safeFileSegment'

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

/**
 * Export a Bruno collection as a map of relative file paths to contents.
 *
 * This plugin reuses the OpenCollection export to render Portman checks for
 * Bruno, then converts that document into Bruno's directory and .bru files.
 * The artifact writes the resulting files to the destination.
 */
export class BrunoPlugin implements OutputPlugin {
  // An empty extension indicates a directory artifact.
  readonly artifact: OutputArtifact = {
    extension: () => '',
    write: (data, destination) => writeBrunoCollection(data as BrunoArtifact, destination)
  }
  export(input: PortmanCollection, options: ExportOptions): ExportResult {
    const nameReport = newReport(input)
    for (const op of Object.values(input.operations))
      for (const assignment of op.variableAssignments)
        if (!/^[\w.-]+$/.test(assignment.name))
          nameReport.issues.push({
            severity: 'error',
            capability: 'variable-assignment',
            requestId: op.requestId,
            message: 'Bruno cannot assign variable name: ' + assignment.name
          })
    finish(nameReport)
    // Reuse the OpenCollection plugin's compatibility checks and scripts.
    // Propagate its report so callers see any unsupported features.
    const rendered = new OpenCollectionPlugin().export(input, {
      ...options,
      format: 'opencollection'
    })
    const collection = rendered.data as OpenCollection
    // The converter accepts one script per phase. Preserve the order of generated and custom scripts.
    combineScripts(collection)
    // Keep Bruno-specific models and serializers inside this adapter.
    const converted = bruno.openCollectionToBruno(collection)
    const files: Record<string, string> = {
      'bruno.json': JSON.stringify(converted.brunoConfig, null, 2) + '\n',
      'collection.bru': bruno.jsonToCollectionBru(converted.root)
    }
    // Sanitize names and resolve collisions before creating file paths.
    for (const environment of converted.environments || []) {
      const base = safeFileSegment(environment.name)
      let name = base
      let index = 1
      while (files['environments/' + name + '.bru']) name = base + '_' + index++
      files['environments/' + name + '.bru'] = bruno.envJsonToBruV2(environment)
    }
    // Folders become directories with folder.bru, and requests become
    // individual .bru files. Reserve Bruno's own names within each folder.
    const visit = (items: any[] = [], prefix = ''): void => {
      const used = new Set(['folder', 'collection', 'bruno', 'environments'])
      for (const [position, item] of items.entries()) {
        const seq = position + 1
        const base = safeFileSegment(item.name || 'request')
        let name = base
        let index = 1
        while (used.has(name.toLowerCase())) name = base + '_' + index++
        used.add(name.toLowerCase())
        const location = prefix + name
        if (item.type === 'folder') {
          files[location + '/folder.bru'] = bruno.jsonToCollectionBru({
            ...item.root,
            meta: { ...item.root?.meta, name: item.name, seq }
          })
          visit(item.items, location + '/')
        } else if (item.type === 'http-request') {
          const request = item.request
          files[location + '.bru'] = bruno.jsonToBruV2({
            meta: {
              name: item.name,
              type: 'http',
              seq,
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
    // Return the file map without writing it, allowing callers to inspect
    // the export or use the artifact writer separately.
    return { data: { files } satisfies BrunoArtifact, report: rendered.report }
  }
}
