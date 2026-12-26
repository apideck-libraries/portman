import type { PortmanConfig } from '../../../types'
import { requestAt } from '../model'
import type { PortmanCollection, PortmanOperation } from '../model'
import { parseJsonTemplate, rawJsonTemplate } from '../../utils/jsonTemplates'

export function applyValueReplacements(
  result: PortmanCollection,
  operations: PortmanOperation[],
  globals: PortmanConfig['globals']
): void {
  const keyValues = globals?.keyValueReplacements || {}
  const values = globals?.valueReplacements || {}
  // Replace user-supplied values only. Collection control fields such as
  // authentication inheritance and request methods must retain their types.
  const replaceValue = (value: any): any => {
    let result = value
    for (const [search, replacement] of Object.entries(values)) {
      if (typeof result === 'string' && search && result.includes(search)) result = replacement
    }
    return result
  }
  const replaceEntries = (entries: any[] = []) => {
    for (const entry of entries) {
      if (Object.prototype.hasOwnProperty.call(keyValues, entry.name))
        entry.value = keyValues[entry.name]
      else entry.value = replaceValue(entry.value)
    }
  }
  const replaceAuth = (auth: any): void => {
    if (!auth || typeof auth !== 'object') return
    const fields = new Set([
      'token',
      'username',
      'password',
      'key',
      'value',
      'accessKeyId',
      'secretAccessKey',
      'sessionToken',
      'accessToken',
      'accessTokenSecret',
      'clientId',
      'clientSecret',
      'authorizationUrl',
      'accessTokenUrl',
      'refreshTokenUrl',
      'callbackUrl',
      'scope',
      'state'
    ])
    for (const [key, value] of Object.entries(auth)) {
      if (value && typeof value === 'object') replaceAuth(value)
      else if (fields.has(key) && typeof value === 'string') {
        const variable = /^\{\{([^{}]+)\}\}$/.exec(value)?.[1]
        const alias = key === 'token' ? 'bearerToken' : key
        const target = [variable, key, alias].find(
          name => name && Object.prototype.hasOwnProperty.call(keyValues, name)
        )
        auth[key] = target ? keyValues[target] : replaceValue(value)
      }
    }
  }
  const replaceJson = (value: any): any => {
    if (Array.isArray(value)) return value.map(replaceJson)
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value).map(([key, child]) => [key, replaceJson(child)])
      )
    return replaceValue(value)
  }
  const replaceBody = (body: any): void => {
    if (!body || Array.isArray(body)) return
    if (body.type === 'form-urlencoded' || body.type === 'multipart-form') replaceEntries(body.data)
    else if (body.type === 'json' && Object.keys(values).length) {
      try {
        body.data = rawJsonTemplate(
          JSON.stringify(replaceJson(parseJsonTemplate(body.data)), null, 2)
        )
      } catch {
        // Keep dynamic or nonstandard JSON examples intact if parsing fails.
      }
    } else if (['text', 'xml', 'sparql', 'html'].includes(body.type))
      body.data = replaceValue(body.data)
  }
  replaceEntries(result.collection.request?.variables as any[])
  for (const environment of result.collection.config?.environments || [])
    replaceEntries(environment.variables)
  replaceAuth(result.collection.request?.auth)
  replaceAuth(result.metadata.runtimeAuth?.parameters)
  for (const op of operations) {
    const http = requestAt(result.collection, op.itemPath).http!
    replaceEntries(http.headers)
    replaceEntries(http.params)
    replaceAuth(http.auth)
    replaceAuth(op.runtimeAuth?.parameters)
    for (const variable of (requestAt(result.collection, op.itemPath).runtime?.variables ||
      []) as any[])
      variable.value = replaceValue(variable.value)
    replaceBody(http.body)
    for (const example of requestAt(result.collection, op.itemPath).examples || []) {
      replaceEntries(example.request?.headers)
      replaceEntries(example.request?.params)
      replaceBody(example.request?.body)
      replaceEntries(example.response?.headers)
      replaceBody(example.response?.body)
    }
  }
}
