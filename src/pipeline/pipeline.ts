import type { OpenCollection } from '@opencollection/types'
import type { PortmanConfig } from '../types'
import {
  clone,
  ExportOptions,
  ExportResult,
  fromOpenCollection,
  InputConverter,
  OpenApiDocument,
  OperationReference,
  OutputPlugin,
  PortmanCollection
} from './core/model'
import { enrichCollection } from './core/enrich'
import { BrunoOpenApiConverter } from './input/openapi'
import { validateOpenCollection } from './core/openCollectionValidation'
import { OpenCollectionPlugin } from './generators/opencollection'
import { PostmanPlugin } from './generators/postman'
import { BrunoJsonPlugin, BrunoPlugin } from './generators/bruno'
import { HttpPlugin } from './generators/http'
import { VitestPlugin } from './generators/vitest'
import { repairMediaTypes } from './input/mediaTypes'
import { jsonArtifact } from './generators/shared/artifacts'
import type { OutputArtifact } from './core/model'
import type { CompatibilityIssue } from './core/model'

export class CollectionPipeline {
  private document?: OpenApiDocument
  private base?: PortmanCollection
  private enriched?: PortmanCollection
  private inputIssues: CompatibilityIssue[] = []
  private readonly plugins = new Map<string, OutputPlugin>([
    ['postman', new PostmanPlugin()],
    ['opencollection', new OpenCollectionPlugin()],
    ['bruno', new BrunoPlugin()],
    ['bruno-json', new BrunoJsonPlugin()],
    ['http', new HttpPlugin()],
    ['vitest', new VitestPlugin()]
  ])

  loadOpenApi(document: OpenApiDocument): void {
    this.document = clone(document)
    this.inputIssues = repairMediaTypes(this.document)
    this.base = undefined
    this.enriched = undefined
  }

  loadOpenCollection(
    collection: OpenCollection,
    sources: Record<string, OperationReference> = {},
    document?: OpenApiDocument
  ): void {
    validateOpenCollection(collection)
    this.document = document && clone(document)
    this.inputIssues = this.document ? repairMediaTypes(this.document) : []
    this.base = fromOpenCollection(collection, sources)
    if (this.inputIssues.length) this.base.metadata.issues = [...this.inputIssues]
    this.enriched = undefined
  }

  convert(
    options: Record<string, unknown> = {},
    baseUrl?: string,
    converter?: InputConverter
  ): PortmanCollection {
    if (!this.document) throw new Error('Load an OpenAPI document before conversion')
    if (baseUrl !== undefined && !baseUrl.trim())
      throw new Error('The base URL override cannot be empty')
    const result = (converter || new BrunoOpenApiConverter(options)).convert(clone(this.document))
    if (this.inputIssues.length) {
      result.metadata.issues = [...(result.metadata.issues || []), ...this.inputIssues]
    }
    if (baseUrl !== undefined) {
      result.collection.request ||= {}
      const vars = (result.collection.request.variables ||= [])
      const index = vars.findIndex(v => v.name === 'baseUrl')
      if (index >= 0) vars[index] = { name: 'baseUrl', value: baseUrl }
      else vars.push({ name: 'baseUrl', value: baseUrl })
      for (const environment of result.collection.config?.environments || []) {
        const envVars = (environment.variables ||= [])
        const envIndex = envVars.findIndex(v => v.name === 'baseUrl')
        if (envIndex >= 0) envVars[envIndex] = { name: 'baseUrl', value: baseUrl }
      }
    }
    this.base = result
    this.enriched = undefined
    return clone(result)
  }

  enrich(
    config: PortmanConfig,
    includeTests = true,
    unknownFormats: string[] = []
  ): PortmanCollection {
    if (!this.base) throw new Error('Load or convert an OpenCollection before enrichment')
    this.enriched = enrichCollection(this.base, config, this.document, includeTests)
    if (unknownFormats.length) {
      for (const op of Object.values(this.enriched.operations)) {
        for (const assertion of op.assertions) {
          if (assertion.type === 'json-schema') assertion.unknownFormats = [...unknownFormats]
        }
      }
    }
    return clone(this.enriched)
  }

  getOpenApi(): OpenApiDocument | undefined {
    return this.document && clone(this.document)
  }
  getOpenCollection(): OpenCollection | undefined {
    return this.base && clone(this.base.collection)
  }
  getPortmanCollection(): PortmanCollection | undefined {
    return this.enriched && clone(this.enriched)
  }

  registerOutputPlugin(format: string, plugin: OutputPlugin): void {
    this.plugins.set(format, plugin)
  }

  outputArtifact(format: string): OutputArtifact {
    const plugin = this.plugins.get(format)
    if (!plugin) throw new Error('Unknown output format: ' + format)
    return plugin.artifact || jsonArtifact
  }

  bundleContractTests(): void {
    if (!this.enriched) throw new Error('Enrich the collection before bundling tests')
    const collection = this.enriched.collection
    const operations = Object.values(this.enriched.operations)
    const identities = new Map(operations.map(op => [op.itemPath.join('/'), op]))
    const byItem = new Map<object, (typeof operations)[number]>()
    const bundle: any = { info: { name: 'Contract Tests', type: 'folder' }, items: [] }
    const move = (items: any[] = [], parent: number[] = [], folders: any[] = []): any[] => {
      const remaining: any[] = []
      items.forEach((item, index) => {
        const location = [...parent, index]
        const op = identities.get(location.join('/'))
        if (op) byItem.set(item, op)
        if (item.items) {
          item.items = move(item.items, location, [...folders, item])
          if (item.items.length) remaining.push(item)
        } else if (op?.hasContractTests && op.requestId.startsWith('req_')) {
          let target = bundle
          for (const source of folders) {
            const name = source.info?.name || 'Folder'
            let folder = target.items.find((entry: any) => entry.items && entry.info?.name === name)
            if (!folder) {
              folder = { ...source, info: { ...source.info, name }, items: [] }
              target.items.push(folder)
            }
            target = folder
          }
          target.items.push(item)
        } else remaining.push(item)
      })
      return remaining
    }
    const remaining = move(collection.items)
    if (bundle.items.length) remaining.unshift(bundle)
    collection.items = remaining
    const update = (items: any[] = [], parent: number[] = []): void =>
      items.forEach((item, index) => {
        const location = [...parent, index]
        const op = byItem.get(item)
        if (op) op.itemPath = location
        if (item.items) update(item.items, location)
      })
    update(collection.items)
  }

  export(options: ExportOptions): ExportResult {
    if (!this.enriched) throw new Error('Enrich the collection before export')
    const plugin = this.plugins.get(options.format)
    if (!plugin) throw new Error('Unknown output format: ' + options.format)
    return plugin.export(clone(this.enriched), options)
  }
}
