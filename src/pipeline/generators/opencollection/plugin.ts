import { rawJsonTemplate } from '../../utils/jsonTemplates'
import { writeOpenCollection } from './write'
import type { OpenCollection } from '@opencollection/types'
import type { OutputArtifact } from '../../core/model'
import { clone, requestAt } from '../../core/model'
import type { ExportOptions, ExportResult, OutputPlugin, PortmanCollection } from '../../core/model'
import { finish, newReport, renderScripts } from '../shared/render'
import { validateOpenCollection } from '../../core/openCollectionValidation'
import { replaceOutput } from '../shared/outputReplacements'

/**
 * Export the OpenCollection request model with Portman enrichments rendered
 * for Bruno-compatible execution. The internal Portman model also carries
 * structured checks and metadata that are not OpenCollection fields.
 *
 * Return the OpenCollection document and compatibility report from export. The
 * artifact handles the bundled YAML file or directory layout when writing.
 */
export class OpenCollectionPlugin implements OutputPlugin {
  // Layout controls both the file extension and the writer.
  readonly artifact: OutputArtifact = {
    extension: options => (options.layout === 'directory' ? '' : '.yml'),
    write: (data, destination, options) =>
      writeOpenCollection(data as OpenCollection, destination, options.layout || 'bundled')
  }
  export(input: PortmanCollection, options: ExportOptions): ExportResult {
    const report = newReport(input)
    // Render into a copy so another export can reuse the original model.
    const collection = clone(input.collection)
    collection.bundled = options.layout !== 'directory'
    if (input.metadata.runtimeAuth) {
      report.issues.push({
        severity: 'error',
        capability: 'authentication',
        message: 'Collection authentication requires Postman-specific settings'
      })
    }
    // Each operation points into the collection tree using itemPath.
    // Render its structured checks and assignments into runtime scripts.
    for (const op of Object.values(input.operations)) {
      const item = requestAt(collection, op.itemPath)
      const body = item.http?.body
      if (body && !Array.isArray(body) && body.type === 'json')
        body.data = rawJsonTemplate(body.data)
      if (op.runtimeAuth) {
        report.issues.push({
          severity: 'error',
          capability: 'authentication',
          requestId: op.requestId,
          message: 'Request authentication requires Postman-specific settings'
        })
      }
      if (op.disableAuth && collection.request?.auth) {
        report.issues.push({
          severity: 'error',
          capability: 'authentication',
          requestId: op.requestId,
          message: 'Cannot disable inherited authentication in OpenCollection'
        })
      }
      // Bruno's declarative assertion reporter uses the expression as its title.
      // Render generated checks as named tests to preserve Portman's report titles.
      const scripts = renderScripts(op, 'bruno', options, report)
      if (scripts.length) {
        item.runtime ||= {}
        item.runtime.scripts ||= []
        item.runtime.scripts.push(...scripts.map(s => ({ type: s.phase, code: s.code })))
      }
    }
    // Collection scripts need the same runtime compatibility checks as
    // request scripts. Unsupported features are recorded in the report.
    for (const script of input.metadata.globalScripts || []) {
      if (script.runtime === 'bruno') {
        collection.request ||= {}
        collection.request.scripts ||= []
        collection.request.scripts.push({ type: script.phase, code: script.code })
      } else {
        report.issues.push({
          severity: 'warning',
          capability: 'custom-script',
          message: 'Custom collection script cannot run in Bruno'
        })
      }
    }
    // Apply output replacements before validating the final document.
    // finish rejects reports containing errors.
    const output = replaceOutput(collection, input)
    validateOpenCollection(output)
    finish(report)
    return { data: output, report }
  }
}
