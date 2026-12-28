import type { OpenApiDocument, OperationReference } from '../core/model'
import { resolvePointer, resolveLocalRef } from '../../utils/jsonPointer'

// Single-step lookup is useful when walking recursive schemas.
export function resolveRef<T = unknown>(document: unknown, ref: string): T | undefined {
  return resolvePointer(document, ref) as T | undefined
}

// Reference Objects must resolve to a value, including through aliases.
export function resolveReference<T = any>(value: T, document: unknown): T | undefined {
  const resolved: any = resolveLocalRef(value, document)
  return resolved && typeof resolved === 'object' && typeof resolved.$ref === 'string'
    ? undefined
    : resolved
}

export interface OpenApiOperation {
  tags?: string[]
  parameters?: any[]
  requestBody?: any
  responses?: Record<string, any>
  security?: Record<string, string[]>[]
  [key: string]: any
}

export function operationFor(
  document: OpenApiDocument | undefined,
  source: OperationReference | undefined
): OpenApiOperation | undefined {
  if (!document || !source) return undefined
  const paths = document.paths as Record<string, Record<string, unknown>> | undefined
  const item = paths?.[source.path] as any
  return (
    source.additional
      ? item?.additionalOperations?.[source.method]
      : (item?.[source.method.toLowerCase()] ?? item?.additionalOperations?.[source.method])
  ) as OpenApiOperation | undefined
}
