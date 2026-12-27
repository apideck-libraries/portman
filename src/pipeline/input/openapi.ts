import { validateOpenCollection } from '../core/openCollectionValidation'
export { validateOpenCollection } from '../core/openCollectionValidation'
import { operationFor } from '../utils/openapiReferences'
import type { OpenCollection } from '@opencollection/types'
import { completeRequest } from './requestDetails'
import { completeResponseExamples } from './responseExamples'
import { documentServers, removeRedundantServer } from '../core/servers'
import { useSchemaExamples } from './schemaExamples'
import { addDeterministicExamples } from './deterministicExamples'
import { repairMediaTypes } from './mediaTypes'
import { checkOpenApiFeatures } from './loadOpenApi'
import { pathOperations } from '../utils/openapiOperations'
import {
  clone,
  fromOpenCollection,
  InputConverter,
  OpenApiDocument,
  OperationReference,
  PortmanCollection,
  requestAt
} from '../core/model'

// Bruno stays behind the input converter boundary.
const bruno: {
  openApiToBruno: (document: unknown, options: Record<string, unknown>) => unknown
  brunoToOpenCollection: (collection: unknown) => OpenCollection
  // oxlint-disable-next-line typescript/no-var-requires
} = require('@usebruno/converters')

type OperationSources = Record<string, { source: OperationReference; name: string }>

function prepareOperations(input: any, sourceDocument: any): OperationSources {
  const sources: Record<string, { source: OperationReference; name: string }> = {}
  let index = 0
  for (const [path, pathItem] of Object.entries(input.paths || {}) as [string, any][]) {
    if (!pathItem) continue
    const staged: any[] = []
    for (const { method, operation, additional } of pathOperations(pathItem)) {
      // Reject malformed media types before invoking upstream code.
      for (const content of [
        operation.requestBody?.content,
        ...Object.values(operation.responses || {}).map((r: any) => r?.content)
      ]) {
        if (!content) continue
        for (const [media, value] of Object.entries(content)) {
          if (!media.includes('/') || !value || typeof value !== 'object') {
            throw new Error(
              'Invalid OpenAPI media type at ' + method.toUpperCase() + ' ' + path + ': ' + media
            )
          }
        }
      }
      const marker = 'portman_operation_' + index++
      sources[marker] = {
        source: {
          operationId: operation.operationId,
          method,
          path,
          ...(additional ? { additional: true } : {})
        },
        name: operation.summary || operation.operationId || path
      }
      operation.summary = marker
      operation.operationId = marker
      // Prefer JSON when several request representations are available.
      const content = operation.requestBody?.content
      if (content?.['application/json']) {
        operation.requestBody.content = {
          'application/json': content['application/json'],
          ...Object.fromEntries(
            Object.entries(content).filter(([type]) => type !== 'application/json')
          )
        }
        const source = sources[marker].source
        operationFor(sourceDocument, source)!.requestBody.content = clone(
          operation.requestBody.content
        )
      }
      if (additional || method === 'QUERY') staged.push(operation)
    }
    if (staged.length) {
      // Bruno's OpenAPI converter only visits fixed methods. Its variant support
      // lets us convert each operation with the same path and inherited settings.
      const base = pathItem.get || staged.shift()
      pathItem.get = base
      base['x-bruno-variants'] = [...(base['x-bruno-variants'] || []), ...staged]
      delete pathItem.query
      delete pathItem.additionalOperations
    }
  }
  return sources
}

function restoreRequests(
  collection: OpenCollection,
  sources: OperationSources,
  sourceDocument: OpenApiDocument,
  options: Record<string, unknown>,
  folderStrategy: string
): Record<string, OperationReference> {
  const sourceById: Record<string, OperationReference> = {}
  let requestIndex = 0
  const visit = (items: any[] = [], parent: number[] = []): void => {
    items.forEach((item, i) => {
      const location = [...parent, i]
      if (item.http) {
        const marker = item.info?.name
        const match = sources[marker]
        if (!match) throw new Error('Cannot identify converted request: ' + marker)
        item.info.name = match.name
        item.http.method = match.source.method
        completeRequest(
          item,
          sourceDocument,
          match.source.path,
          match.source.method,
          options,
          match.source.additional
        )
        if (options.enableOptionalParameters !== false) {
          const enabled = new Set<string>()
          for (const entry of [...(item.http.params || []), ...(item.http.headers || [])]) {
            const key = ('type' in entry ? entry.type : 'header') + ':' + entry.name.toLowerCase()
            if (!enabled.has(key)) {
              delete entry.disabled
              enabled.add(key)
            }
          }
        }
        sourceById['req_' + location.join('_')] = match.source
        requestIndex++
      } else if (item.items) visit(item.items, location)
    })
  }
  visit(collection.items)
  if (requestIndex !== Object.keys(sources).length) {
    throw new Error('OpenAPI conversion lost or duplicated operations')
  }
  if (
    !collection.config?.environments?.some(env => env.variables?.some(v => v.name === 'baseUrl'))
  ) {
    collection.request ||= {}
    collection.request.variables ||= []
    if (!collection.request.variables.some(v => v.name === 'baseUrl')) {
      collection.request.variables.push({ name: 'baseUrl', value: '/' })
    }
  }
  if (folderStrategy === 'none') {
    // Flatten before assigning identities so request paths remain stable.
    const flattened: any[] = []
    const flattenedSources: Record<string, OperationReference> = {}
    const flatten = (items: any[] = [], parent: number[] = []): void => {
      items.forEach((item, index) => {
        const location = [...parent, index]
        if (item.http) {
          flattenedSources['req_' + flattened.length] = sourceById['req_' + location.join('_')]
          flattened.push(item)
        } else if (item.items) flatten(item.items, location)
      })
    }
    flatten(collection.items)
    collection.items = flattened
    for (const key of Object.keys(sourceById)) delete sourceById[key]
    Object.assign(sourceById, flattenedSources)
  }
  return sourceById
}

function finalizeCollection(
  collection: OpenCollection,
  sourceById: Record<string, OperationReference>,
  document: OpenApiDocument,
  sourceDocument: OpenApiDocument,
  schemaResolution: boolean
): PortmanCollection {
  // Bruno's generated bearer placeholder differs from Portman's established variable.
  const normalizeAuth = (auth: any) => {
    if (auth?.type === 'bearer' && auth.token === '{{token}}') auth.token = '{{bearerToken}}'
  }
  normalizeAuth(collection.request?.auth)
  const result = fromOpenCollection(collection, sourceById)
  const inherited = result.collection.request?.auth
  const requests = Object.values(result.operations)
  const servers = documentServers(sourceDocument)
  result.metadata.servers = servers
  const isPublic = (source: OperationReference): boolean => {
    const doc = document as any
    const operation = operationFor(document, source)
    const security = operation?.security ?? doc.security
    return (
      !Array.isArray(security) ||
      security.length === 0 ||
      security.some((requirement: object) => Object.keys(requirement).length === 0)
    )
  }
  const splitAuth = !!inherited && requests.some(op => op.source && isPublic(op.source))
  if (splitAuth) delete result.collection.request!.auth
  for (const op of requests) {
    const item = requestAt(result.collection, op.itemPath)
    const http = item.http!
    removeRedundantServer(item, servers)
    if (op.source && item.examples?.length) {
      op.savedResponses = completeResponseExamples(
        item,
        operationFor(sourceDocument, op.source),
        sourceDocument,
        schemaResolution
      )
    }
    normalizeAuth(http.auth)
    if (op.source && isPublic(op.source)) {
      const operation = operationFor(document, op.source)
      if (
        (Array.isArray(operation?.security) && operation.security.length === 0) ||
        inherited ||
        (http.auth && http.auth !== 'inherit')
      )
        op.disableAuth = true
      delete http.auth
    } else if (splitAuth && inherited && (!http.auth || http.auth === 'inherit')) {
      http.auth = clone(inherited)
      op.inheritedAuth = true
    }
  }
  return result
}

export class BrunoOpenApiConverter implements InputConverter {
  constructor(private options: Record<string, unknown> = {}) {}

  convert(document: OpenApiDocument): PortmanCollection {
    const input: any = clone(document)
    checkOpenApiFeatures(input)
    const repairs = repairMediaTypes(input)
    const sourceDocument = clone(input)
    const resolution =
      this.options.parametersResolution ||
      this.options.exampleParametersResolution ||
      this.options.requestParametersResolution ||
      'Example'
    const schemaResolution = String(resolution).toLowerCase() === 'schema'
    const exampleWarnings = schemaResolution ? [] : addDeterministicExamples(input)
    if (schemaResolution) useSchemaExamples(input)
    const sources = prepareOperations(input, sourceDocument)
    const folderStrategy = String(this.options.folderStrategy || 'Paths').toLowerCase()
    const groupBy = folderStrategy === 'paths' ? 'path' : 'tags'
    let collection: OpenCollection
    try {
      collection = bruno.brunoToOpenCollection(
        bruno.openApiToBruno(input, { groupBy, authPlacement: 'collection' })
      )
    } catch (error) {
      throw new Error('OpenAPI to OpenCollection conversion failed: ' + (error as Error).message)
    }
    const info = (document as any).info
    collection.info ||= {}
    if (info?.version) collection.info.version = String(info.version)
    if (info?.summary) collection.info.summary = info.summary
    if (info?.description || info?.contact?.email) {
      collection.docs = [
        info.description || '',
        info.contact?.email ? 'Contact Support:\n Email: ' + info.contact.email : ''
      ]
        .filter(Boolean)
        .join('\n\n')
    }
    // The legacy collection follows the declared OpenAPI tag order.
    const tagOrder = new Map(
      ((document as any).tags || []).map((tag: any, index: number) => [tag.name, index])
    )
    collection.items?.sort(
      (a: any, b: any) =>
        ((tagOrder.get(a.info?.name) as number) ?? Number.MAX_SAFE_INTEGER) -
        ((tagOrder.get(b.info?.name) as number) ?? Number.MAX_SAFE_INTEGER)
    )
    const sourceById = restoreRequests(
      collection,
      sources,
      sourceDocument,
      this.options,
      folderStrategy
    )
    const result = finalizeCollection(
      collection,
      sourceById,
      document,
      sourceDocument,
      schemaResolution
    )
    validateOpenCollection(collection)
    if (repairs.length || exampleWarnings.length)
      result.metadata.issues = [
        ...repairs,
        ...exampleWarnings.map(message => ({
          severity: 'warning' as const,
          capability: 'example-generation',
          message
        }))
      ]
    return this.withIssues(result)
  }

  private withIssues(result: PortmanCollection): PortmanCollection {
    const supported = new Set([
      'folderStrategy',
      'parametersResolution',
      'requestParametersResolution',
      'exampleParametersResolution',
      'keepImplicitHeaders',
      'enableOptionalParameters'
    ])
    for (const [key, value] of Object.entries(this.options)) {
      const resolution = [
        'parametersResolution',
        'requestParametersResolution',
        'exampleParametersResolution'
      ].includes(key)
      if (resolution && !['example', 'schema'].includes(String(value).toLowerCase())) {
        ;(result.metadata.issues ||= []).push({
          severity: 'warning',
          capability: 'converter-option',
          message: key + '=' + value + ' is unsupported by the Bruno converter'
        })
      } else if (
        !supported.has(key) ||
        (key === 'folderStrategy' &&
          !['tags', 'paths', 'none'].includes(String(value).toLowerCase()))
      ) {
        ;(result.metadata.issues ||= []).push({
          severity: 'warning',
          capability: 'converter-option',
          message: 'Unsupported converter option: ' + key
        })
      }
    }
    return result
  }
}
