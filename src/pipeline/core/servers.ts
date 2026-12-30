import type { OpenCollection } from '@opencollection/types'
import type { HttpRequest } from './openCollectionTypes'
import { clone, PortmanCollection } from './model'

// Write server variables as {{name}}, and leave names that are already written that way.
const normalize = (url: unknown): string =>
  String(url || '')
    .replace(/(?<!\{)\{([^{}]+)\}(?!\})/g, '{{$1}}')
    .replace(/\/$/, '')

const requestServer = (item: HttpRequest): any =>
  item.runtime?.variables?.find((variable: any) => variable.name === 'baseUrl')

function removeVariables(item: HttpRequest, names: Set<string>): void {
  const variables = (item.runtime?.variables || []).filter((v: any) => !names.has(v.name))
  if (variables.length) item.runtime!.variables = variables
  else delete item.runtime?.variables
  if (item.runtime && !Object.keys(item.runtime).length) delete item.runtime
}

// List the distinct servers of an OpenAPI document in declaration order.
export function documentServers(input: unknown): string[] {
  const document = input as any
  const urls = new Set<string>()
  const add = (servers: any): void => {
    for (const server of Array.isArray(servers) ? servers : []) urls.add(normalize(server?.url))
  }
  add(document?.servers?.length ? document.servers : [{ url: '/' }])
  for (const pathItem of Object.values(document?.paths || {}) as any[]) {
    add(pathItem?.servers)
    for (const operation of Object.values(pathItem || {}) as any[]) add(operation?.servers)
    for (const operation of Object.values(pathItem?.additionalOperations || {}) as any[])
      add(operation?.servers)
  }
  return Array.from(urls)
}

// A request that repeats the main server must follow later changes to baseUrl.
export function removeRedundantServer(item: HttpRequest, servers: string[]): void {
  const server = requestServer(item)
  if (server && normalize(server.value) === servers[0])
    removeVariables(item, new Set((item.runtime?.variables || []).map((v: any) => v.name)))
}

// The model overrides baseUrl on requests with their own server. Outputs without variables on
// a request use a separate collection variable instead. The numbering follows the servers of
// the document, so the names match the legacy pipeline and existing environments.
export function aliasRequestServers(input: PortmanCollection): OpenCollection {
  const collection = clone(input.collection)
  const names = new Map<string, string>()
  const servers = input.metadata.servers || ['']
  servers.forEach((url, index) => names.set(url, 'baseUrl' + (index || '')))
  const environments = collection.config?.environments || []
  const scopes = () =>
    environments.length
      ? environments.map(environment => (environment.variables ||= []) as any[])
      : [((collection.request ||= {}).variables ||= []) as any[]]
  const alias = (item: any): void => {
    if (item.items) return item.items.forEach(alias)
    const server = requestServer(item)
    if (!server || server.disabled || typeof server.value !== 'string' || !item.http) return
    let url: string = server.value
    let name = names.get(normalize(url))
    if (!name) {
      name = 'baseUrl' + names.size
      names.set(normalize(url), name)
    }
    const used = new Set(['baseUrl'])
    for (const variable of item.runtime.variables) {
      const token = '{{' + variable.name + '}}'
      if (variable === server || !url.includes(token)) continue
      used.add(variable.name)
      const conflicts = scopes().some(scope =>
        scope.some(entry => entry.name === variable.name && entry.value !== variable.value)
      )
      // The same server variable may have another default elsewhere in the document.
      if (conflicts) url = url.split(token).join(String(variable.value ?? ''))
      else
        for (const scope of scopes())
          if (!scope.some(entry => entry.name === variable.name))
            scope.push({ name: variable.name, value: variable.value })
    }
    for (const scope of scopes())
      if (!scope.some(entry => entry.name === name)) scope.push({ name, value: url })
    for (const request of [item.http, ...(item.examples || []).map((e: any) => e.request)])
      if (request?.url) request.url = request.url.replace(/^\{\{baseUrl\}\}/, '{{' + name + '}}')
    removeVariables(item, used)
  }
  collection.items?.forEach(alias)
  return collection
}
