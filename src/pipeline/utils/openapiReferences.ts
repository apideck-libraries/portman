import type { OpenApiDocument, OperationReference } from '../core/model'

// Local JSON Pointer references are resolved one step at a time. Callers own
// reference chaining and cycle detection.
export function resolveRef<T = unknown>(document: unknown, ref: string): T | undefined {
  if (ref === '#') return document as T
  if (!ref.startsWith('#/')) return undefined
  return ref
    .slice(2)
    .split('/')
    .reduce<unknown>((value, part) => {
      if (value === null || typeof value !== 'object') return undefined
      return (value as Record<string, unknown>)[part.replace(/~1/g, '/').replace(/~0/g, '~')]
    }, document) as T | undefined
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
