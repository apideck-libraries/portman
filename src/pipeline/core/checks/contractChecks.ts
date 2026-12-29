import { operationFor } from '../../utils/openapiReferences'
import type { ContractTestConfig } from '../../../types'
import { getRequestBodyExample, matchWildcard } from '../../../utils'
import { resolveReference } from '../../utils/openapiReferences'
import { requestValue } from '../../utils/requestSchema'
import { requestAt } from '../model'
import type { OpenApiDocument, PortmanCollection, PortmanOperation } from '../model'
import { statusRange } from '../statusRanges'
import type { StatusRange } from '../statusRanges'
import { checkResponseStatusSuccess } from './contract/checkResponseStatusSuccess'
import { checkResponseStatusCode } from './contract/checkResponseStatusCode'
import { checkResponseTime } from './contract/checkResponseTime'
import { checkResponseContentType } from './contract/checkResponseContentType'
import { checkResponseJsonBody } from './contract/checkResponseJsonBody'
import { checkResponseBodyEmpty } from './contract/checkResponseBodyEmpty'
import { checkResponseHeader } from './contract/checkResponseHeader'
import { checkResponseJsonSchema } from './contract/checkResponseJsonSchema'

type ResponseSelection = {
  code: number | StatusRange
  response: any
  contentType?: string
  content?: any
}

export function responseFor(
  operation: Record<string, any> | undefined,
  setting: ContractTestConfig,
  document?: OpenApiDocument
): ResponseSelection | undefined {
  const responses = operation?.responses || {}
  const [code, media] = (setting.openApiResponse || '').split('::').map(part => part.trim())
  const entries = Object.entries(responses)
  const entry =
    entries.find(([key]) =>
      code
        ? code === 'default'
          ? key === code
          : matchWildcard(key.toLowerCase(), code.toLowerCase())
        : /^2(?:\d\d|XX)$/i.test(key)
    ) ||
    (code && /^[1-5]\d\d$/.test(code)
      ? entries.find(([key]) => statusRange(key) === code[0] + 'xx')
      : undefined) ||
    (!code
      ? entries.find(([key]) => /^3(?:\d\d|XX)$/i.test(key) || key === 'default') ||
        entries.find(([key]) => statusRange(key))
      : undefined)
  if (!entry) return undefined
  const response: any = resolveReference(entry[1], document)
  if (!response)
    throw new Error(
      'Dereference OpenAPI response references before enrichment: ' + (entry[1] as any)?.$ref
    )
  const produces =
    operation?.produces || (document as any)?.produces || Object.keys(response.examples || {})
  const content =
    response.content ||
    (response.schema
      ? Object.fromEntries(
          (produces.length ? produces : ['application/json']).map((media: string) => [
            media,
            { schema: response.schema }
          ])
        )
      : {})
  const types = Object.keys(content)
  const contentType = media ? types.find(t => matchWildcard(t, media)) : types[0]
  return {
    code: statusRange(entry[0]) ?? Number(entry[0]),
    response,
    contentType,
    content: contentType ? content[contentType] : undefined
  }
}

export function warnContractSelection(
  result: PortmanCollection,
  op: PortmanOperation,
  message: string,
  capability = 'contract-selection'
): void {
  ;(result.metadata.issues ||= []).push({
    severity: 'warning',
    capability,
    requestId: op.requestId,
    message
  })
}

export function applyMediaPreferences(
  result: PortmanCollection,
  op: PortmanOperation,
  setting: { openApiRequest?: string; openApiResponse?: string },
  document?: OpenApiDocument
): void {
  const http = requestAt(result.collection, op.itemPath).http!
  const operation: any = operationFor(document, op.source)
  const setHeader = (name: string, value: string) => {
    http.headers ||= []
    const header = http.headers.find(h => h.name.toLowerCase() === name.toLowerCase())
    if (header) {
      header.value = value
      delete header.disabled
    } else http.headers.push({ name, value })
  }
  if (setting.openApiRequest) {
    const content = operation?.requestBody?.content
    const media = Object.keys(content || {}).find(key =>
      matchWildcard(key, setting.openApiRequest!)
    )
    if (!media) {
      warnContractSelection(
        result,
        op,
        'Requested OpenAPI request content type was not found: ' + setting.openApiRequest
      )
    } else {
      setHeader('Content-Type', media)
      const example = getRequestBodyExample(operation.requestBody, media)
      if (example !== undefined) {
        let data = example
        if (media.includes('json')) {
          try {
            data = JSON.stringify(
              requestValue(JSON.parse(example), content[media]?.schema, document),
              null,
              2
            )
          } catch {
            /* Preserve non-JSON examples as supplied. */
          }
        }
        const body = {
          type: media.includes('json')
            ? ('json' as const)
            : media.includes('xml')
              ? ('xml' as const)
              : ('text' as const),
          data
        }
        http.body = body
      }
    }
  }
  const media = setting.openApiResponse?.split('::')[1]?.trim()
  if (media) {
    const selected = responseFor(operation, setting as ContractTestConfig, document)
    if (!selected?.contentType)
      warnContractSelection(
        result,
        op,
        'Requested OpenAPI response content type was not found: ' + media
      )
    else setHeader('Accept', selected.contentType)
  }
}

export function contractAssertions(
  op: PortmanOperation,
  setting: ContractTestConfig,
  document: OpenApiDocument | undefined
): void {
  if (!op.source)
    throw new Error(
      'An OpenAPI operation reference is required for contract tests: ' + op.requestId
    )
  const source = op.source
  const schema = operationFor(document, source)
  const selected = responseFor(schema, setting, document)
  if (!selected) return
  // An inferred redirect or default response cannot imply a successful status.
  if (
    selected.code === '2xx' ||
    (typeof selected.code === 'number' && selected.code >= 200 && selected.code < 300)
  )
    checkResponseStatusSuccess(op, setting)
  checkResponseStatusCode(op, setting, selected.code)
  checkResponseTime(op, setting)
  if (selected.contentType) {
    checkResponseContentType(op, setting, selected.contentType)
    if (selected.contentType.includes('json')) {
      checkResponseJsonBody(op, setting)
      checkResponseJsonSchema(op, setting, selected.content?.schema, document)
    }
  } else if (selected.code === 204) {
    checkResponseBodyEmpty(op, setting)
  }
  checkResponseHeader(op, setting, selected.response)
}
