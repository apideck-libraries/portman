// Accepted for CLI compatibility. Newman execution is handled outside Portman.
export type NewmanRunOptions = Record<string, unknown>

export interface PortmanOptions {
  pipeline?: 'opencollection' | 'v1' | 'legacy'
  format?: string
  layout?: 'bundled' | 'directory'
  compatibility?: 'strict' | 'warn'
  conversionReport?: string
  runPortman?: boolean
  portmanReport?: string
  portmanEnvironment?: string
  portmanTimeout?: number
  portmanFollowRedirects?: boolean

  url?: string
  local?: string
  baseUrl?: string
  output?: string
  runNewman?: boolean
  checkTls?: boolean
  newmanIterationData?: string
  newmanRunOptions?: string | Partial<NewmanRunOptions>
  newmanOptionsFile?: string
  jsonReport?: string
  postmanUid?: string
  postmanWorkspaceName?: string
  postmanRefreshCache?: boolean
  postmanFastSync?: boolean
  localPostman?: string
  uploadOnly?: boolean
  syncPostman?: boolean
  ignoreCircularRefs?: boolean
  includeTests?: boolean
  bundleContractTests?: boolean
  portmanConfigFile?: string
  portmanConfigPath?: string
  postmanConfigFile?: string
  postmanConfigPath?: string
  filterFile?: string
  oaOutput?: string
  envFile?: string
  collectionName?: string
  cliOptionsFile?: string
  oaLocal?: string
  oaUrl?: string
  init?: boolean
  logAssignVariables?: boolean
  warn?: boolean
  extraUnknownFormats?: string[]
  syncPostmanCollectionIds?: boolean
}
