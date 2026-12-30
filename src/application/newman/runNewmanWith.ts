export interface RunNewmanReportOptions {
  jsonReport?: string
  spec?: string
  baseUrl?: string
  operationIdMap?: unknown
  separatorSymbol?: string
}

const message =
  'Newman execution is no longer bundled with Portman. Execution was skipped. ' +
  'Run the exported Postman collection with Newman in your own project.'

export function warnNewmanExternal(): void {
  console.warn('Portman warning: ' + message)
  console.warn('  npx newman run <collection.json> --ignore-redirects')
}

/** @deprecated Run Newman independently against the exported collection. */
export function runNewmanWith(
  _collectionFile: string,
  _environmentFile: string,
  _iterationData: string | undefined,
  _options: Record<string, unknown>,
  _reportOptions: RunNewmanReportOptions = {}
): Promise<void> {
  return Promise.reject(new Error(message))
}
