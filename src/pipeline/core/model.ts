import { createHash } from 'crypto'
import type { HttpRequest } from './openCollectionTypes'
import type { OpenCollection } from '@opencollection/types'
import type { OpenAPIV2, OpenAPIV3 } from 'openapi-types'
import type { StatusRange } from './statusRanges'

export interface OpenApi31Document {
  openapi: string
  info: { title: string; version: string; [key: string]: unknown }
  paths?: Record<string, unknown>
  [key: string]: unknown
}

export type OpenApiDocument = OpenAPIV2.Document | OpenAPIV3.Document | OpenApi31Document

export interface OperationReference {
  operationId?: string
  method: string
  path: string
  additional?: boolean
}

export type PortmanAssertion =
  | { type: 'status'; name: string; code: number | StatusRange }
  | { type: 'time'; name: string; maxMs: number }
  | { type: 'header'; name: string; header: string; check: ValueCheck; whenPresent?: boolean }
  | {
      type: 'body'
      name: string
      path: string
      check: ValueCheck
      whenPresent?: boolean
      match?: unknown
    }
  | { type: 'json'; name: string }
  | { type: 'empty'; name: string }
  | { type: 'json-schema'; name: string; schema: unknown; unknownFormats?: string[] }

export interface ValueCheck {
  exists?: boolean
  equals?: unknown
  contains?: string
  oneOf?: unknown[]
  length?: number | string
  minLength?: number | string
  maxLength?: number | string
  custom?: string
}

export interface VariableAssignment {
  name: string
  source: 'response.body' | 'response.header' | 'request.body' | 'value'
  path?: string
  value?: unknown
}

export interface RuntimeScript {
  runtime: 'postman' | 'bruno' | 'portman'
  phase: 'before-request' | 'after-response' | 'tests'
  code: string
  prepend?: boolean
  overwrite?: boolean
}

export interface RuntimeAuthentication {
  runtime: 'postman'
  type: string
  parameters: Record<string, unknown>
}

export interface SavedResponse {
  // Index of the entry in the examples of the OpenCollection request.
  example: number
  name: string
}

export interface PortmanOperation {
  requestId: string
  itemPath: number[]
  source?: OperationReference
  assertions: PortmanAssertion[]
  variableAssignments: VariableAssignment[]
  scripts: RuntimeScript[]
  disableAuth?: boolean
  inheritedAuth?: boolean
  // Path values explicitly set by request or variation overwrites.
  pathVariableOverrides?: string[]
  hasContractTests?: boolean
  runtimeAuth?: RuntimeAuthentication
  savedResponses?: SavedResponse[]
  // Message to log when circular references prevent validation of the response.
  skippedSchemaValidation?: string
}

export interface PortmanCollection {
  collection: OpenCollection
  metadata: {
    name: string
    // Distinct server URLs of the OpenAPI document. The first one is the main server.
    servers?: string[]
    issues?: CompatibilityIssue[]
    globalScripts?: RuntimeScript[]
    runtimeAuth?: RuntimeAuthentication
    replacements?: { searchFor: string; replaceWith: string }[]
    rawReplacements?: { searchFor: string; replaceWith: string }[]
    // Variables supplied by configuration or a directly loaded collection.
    configuredVariables?: string[]
  }
  operations: Record<string, PortmanOperation>
}

export interface CompatibilityIssue {
  severity: 'warning' | 'error'
  capability: string
  requestId?: string
  message: string
  assertion?: string
}

export interface ConversionReport {
  issues: CompatibilityIssue[]
  omittedAssertions: { requestId: string; name: string }[]
}

export interface ExportOptions {
  format: string
  logAssignVariables?: boolean
  layout?: 'bundled' | 'directory'
  compatibility?: 'strict' | 'warn'
}

export interface ExportResult {
  data: unknown
  report: ConversionReport
}

export interface OutputPlugin {
  export(collection: PortmanCollection, options: ExportOptions): ExportResult
  artifact?: OutputArtifact
}

export interface OutputArtifact {
  extension(options: ExportOptions): string
  write(data: unknown, destination: string, options: ExportOptions): void | Promise<void>
}

export interface InputConverter {
  convert(document: OpenApiDocument): PortmanCollection
}

export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

export function requestAt(collection: OpenCollection, indexes: number[]): HttpRequest {
  let items = collection.items
  let item: any
  for (const index of indexes) {
    item = items?.[index]
    items = item?.items
  }
  if (!item?.http)
    throw new Error('Request identity points to a missing HTTP request: ' + indexes.join('/'))
  return item as HttpRequest
}

export function stableId(prefix: string, value: unknown): string {
  return prefix + createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 20)
}

export function fromOpenCollection(
  input: OpenCollection,
  sources: Record<string, OperationReference> = {}
): PortmanCollection {
  const collection = clone(input)
  const operations: Record<string, PortmanOperation> = {}
  function visit(items: any[] = [], parent: number[] = []): void {
    items.forEach((item, index) => {
      const itemPath = [...parent, index]
      if (item.http) {
        const positional = 'req_' + itemPath.join('_')
        const path =
          String(item.http.url || '/')
            .replace(/^\{\{[^}]+\}\}|^https?:\/\/[^/]+/i, '')
            .split(/[?#]/)[0] || '/'
        const normalizedPath = path.replace(/:([a-zA-Z0-9_]+)/g, '{$1}')
        const direct = stableId('req_', [String(item.http.method).toUpperCase(), normalizedPath])
        const source = sources[positional] || sources[direct]
        const baseId = source
          ? stableId('req_', [
              source.additional ? source.method : source.method.toUpperCase(),
              source.path
            ])
          : direct
        let requestId = baseId
        let occurrence = 1
        while (operations[requestId]) requestId = baseId + '_' + ++occurrence
        operations[requestId] = {
          requestId,
          itemPath,
          source,
          assertions: [],
          variableAssignments: [],
          scripts: []
        }
      } else if (item.items) visit(item.items, itemPath)
    })
  }
  visit(collection.items)
  return {
    collection,
    metadata: {
      name: collection.info?.name || 'portman-collection',
      configuredVariables: [
        ...(collection.request?.variables || []).map(variable => variable.name),
        ...(collection.config?.environments || []).flatMap(environment =>
          (environment.variables || []).flatMap(variable => (variable.name ? [variable.name] : []))
        )
      ]
    },
    operations
  }
}
