import type { Auth, HttpDetails } from './openCollectionTypes'
import type { SecurityOverwrite } from '../../types'
import type { RuntimeAuthentication } from './model'
import type { PortmanCollection, PortmanOperation } from './model'

export type NormalizedSecurity =
  | { kind: 'remove' }
  | { kind: 'set'; auth?: Auth; runtimeAuth?: RuntimeAuthentication }

// Normalize the common configuration once. Callers apply the result at the
// collection or request scope, where inheritance and removal differ.
export function normalizeSecurity(
  setting: SecurityOverwrite,
  current?: Auth
): NormalizedSecurity | undefined {
  if (setting.remove) return { kind: 'remove' }
  if (setting.bearer) return { kind: 'set', auth: { type: 'bearer', ...setting.bearer } }
  if (setting.basic) return { kind: 'set', auth: { type: 'basic', ...setting.basic } }
  const key = setting.apikey || setting.apiKey
  if (key) {
    const previous =
      current && current !== 'inherit' && current.type === 'apikey' ? current : undefined
    return {
      kind: 'set',
      auth: {
        ...previous,
        type: 'apikey',
        key: key.key ?? previous?.key,
        value: key.value,
        placement:
          key.in === undefined
            ? previous?.placement || 'header'
            : key.in === 'query'
              ? 'query'
              : 'header'
      }
    }
  }
  const advanced = advancedSecurity(setting, current)
  return advanced ? { kind: 'set', ...advanced } : undefined
}

// Resolve authentication through collection and folder scopes for partial overwrites.
export function authForOperation(
  collection: PortmanCollection,
  op: PortmanOperation
): Auth | undefined {
  if (op.disableAuth) return undefined
  let auth = collection.collection.request?.auth
  let items: any[] | undefined = collection.collection.items
  for (const index of op.itemPath) {
    const item = items?.[index]
    const local = item?.http?.auth ?? item?.request?.auth
    if (local && local !== 'inherit') auth = local
    items = item?.items
  }
  return auth
}

// Some converters also emit the API key as a header or query parameter.
// Remove that old placeholder when replacing the effective authentication.
export function removeApiKeyEntries(http: HttpDetails, auth: Auth | undefined): void {
  if (!auth || auth === 'inherit' || auth.type !== 'apikey' || !auth.key) return
  if (auth.placement === 'query') {
    if (http.params)
      http.params = http.params.filter(p => p.type !== 'query' || p.name !== auth.key)
  } else if (http.headers) {
    http.headers = http.headers.filter(h => h.name.toLowerCase() !== auth.key!.toLowerCase())
  }
}

export function advancedSecurity(
  setting: SecurityOverwrite,
  current?: Auth
): { auth?: Auth; runtimeAuth?: RuntimeAuthentication } | undefined {
  const type = ['awsv4', 'digest', 'ntlm', 'oauth1', 'oauth2', 'edgegrid', 'hawk', 'other'].find(
    key => setting[key] !== undefined
  )
  if (!type) return undefined
  const raw = setting[type]
  const scheme = type === 'other' ? String(raw?.type || '') : type
  const parameters: Record<string, unknown> = Array.isArray(raw)
    ? Object.fromEntries(raw.map(attribute => [attribute.key, attribute.value]))
    : { ...raw }
  delete parameters.type
  const extension: RuntimeAuthentication = { runtime: 'postman', type: scheme, parameters }
  const base: any =
    current && current !== 'inherit' && current.type === scheme ? { ...current } : { type: scheme }
  const mappings: Record<string, Record<string, string>> = {
    digest: { username: 'username', password: 'password' },
    ntlm: { username: 'username', password: 'password', domain: 'domain' },
    awsv4: {
      accessKey: 'accessKeyId',
      secretKey: 'secretAccessKey',
      sessionToken: 'sessionToken',
      service: 'service',
      region: 'region',
      profileName: 'profileName'
    },
    oauth1: {
      consumerKey: 'consumerKey',
      consumerSecret: 'consumerSecret',
      token: 'accessToken',
      tokenSecret: 'accessTokenSecret',
      callback: 'callbackUrl',
      verifier: 'verifier',
      signatureMethod: 'signatureMethod',
      timestamp: 'timestamp',
      nonce: 'nonce',
      version: 'version',
      realm: 'realm'
    }
  }
  if (scheme === 'oauth2') {
    const flows: Record<string, string> = {
      client_credentials: 'client_credentials',
      password: 'resource_owner_password_credentials',
      authorization_code: 'authorization_code',
      implicit: 'implicit'
    }
    if (parameters.grant_type !== undefined) base.flow = flows[String(parameters.grant_type)]
    if (!base.flow) return { runtimeAuth: extension }
    const direct: Record<string, string> = {
      authUrl: 'authorizationUrl',
      accessTokenUrl: 'accessTokenUrl',
      refreshTokenUrl: 'refreshTokenUrl',
      redirect_uri: 'callbackUrl',
      scope: 'scope',
      state: 'state'
    }
    let extra = false
    for (const [key, value] of Object.entries(parameters)) {
      if (key === 'grant_type') continue
      if (direct[key]) base[direct[key]] = value
      else if (key === 'clientId' || key === 'clientSecret')
        base.credentials = { ...base.credentials, [key]: value }
      else if (key === 'client_authentication' && (value === 'body' || value === 'header')) {
        base.credentials = {
          ...base.credentials,
          placement: value === 'body' ? 'body' : 'basic_auth_header'
        }
      } else if (key === 'username' || key === 'password')
        base.resourceOwner = { ...base.resourceOwner, [key]: value }
      else if (key === 'usePkce') base.pkce = { ...base.pkce, disabled: !value }
      else if (key === 'codeChallengeMethod') base.pkce = { ...base.pkce, method: value }
      else extra = true
    }
    return { auth: base as Auth, runtimeAuth: extra ? extension : undefined }
  }
  if (!(scheme in mappings)) return { runtimeAuth: extension }
  let extra = false
  for (const [key, value] of Object.entries(parameters)) {
    const target = mappings[scheme][key]
    if (target) base[target] = value
    else extra = true
  }
  return { auth: base as Auth, runtimeAuth: extra ? extension : undefined }
}
