// OpenAPI's fixed operation fields use lowercase keys. Additional methods
// retain their declared spelling because HTTP method names are case-sensitive.
export const openApiMethods = [
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
  'query'
]

export interface OpenApiPathOperation {
  method: string
  operation: any
  additional?: boolean
}

export function pathOperations(input: unknown): OpenApiPathOperation[] {
  const item = input as any
  if (!item || typeof item !== 'object') return []
  const operations: OpenApiPathOperation[] = []
  for (const [key, operation] of Object.entries(item) as [string, any][]) {
    if (openApiMethods.includes(key) && operation)
      operations.push({ method: key.toUpperCase(), operation })
    if (key !== 'additionalOperations' || !operation) continue
    for (const [method, extra] of Object.entries(operation) as [string, any][]) {
      if (
        !/^[A-Za-z0-9!#$%&'*+.^_\x60|~-]+$/.test(method) ||
        openApiMethods.some(fixed => fixed.toUpperCase() === method)
      ) {
        throw new Error('Invalid additionalOperations method: ' + method)
      }
      if (extra) operations.push({ method, operation: extra, additional: true })
    }
  }
  return operations
}
