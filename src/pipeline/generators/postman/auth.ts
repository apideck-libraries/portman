import type { RuntimeAuthentication } from '../../core/model'

export function postmanDescription(description: unknown): any {
  return typeof description === 'string'
    ? { content: description, type: 'text/plain' }
    : description
}

export function authToPostman(input: unknown): any {
  const auth = input as any
  if (!auth || auth === 'inherit') return undefined
  if (
    !['apikey', 'basic', 'bearer', 'digest', 'ntlm', 'awsv4', 'oauth1', 'oauth2'].includes(
      auth.type
    )
  ) {
    throw new Error('Unsupported request authentication: ' + auth.type)
  }
  const type = auth.type
  const fields: Record<string, unknown> = {}
  if (type === 'oauth2') {
    const grants: Record<string, string> = {
      client_credentials: 'client_credentials',
      resource_owner_password_credentials: 'password',
      authorization_code: 'authorization_code',
      implicit: 'implicit'
    }
    if (!grants[auth.flow]) throw new Error('Unsupported OAuth 2 flow: ' + auth.flow)
    Object.assign(fields, {
      grant_type: grants[auth.flow],
      authUrl: auth.authorizationUrl,
      accessTokenUrl: auth.accessTokenUrl,
      refreshTokenUrl: auth.refreshTokenUrl,
      redirect_uri: auth.callbackUrl,
      scope: auth.scope,
      state: auth.state,
      clientId: auth.credentials?.clientId,
      clientSecret: auth.credentials?.clientSecret,
      client_authentication: auth.credentials?.placement === 'body' ? 'body' : undefined,
      username: auth.resourceOwner?.username,
      password: auth.resourceOwner?.password,
      usePkce: auth.pkce ? !auth.pkce.disabled : undefined,
      codeChallengeMethod: auth.pkce?.method
    })
    if (auth.tokenConfig?.placement?.query) fields.addTokenTo = 'queryParams'
  } else {
    const names: Record<string, string> = {
      placement: 'in',
      accessKeyId: 'accessKey',
      secretAccessKey: 'secretKey',
      accessToken: 'token',
      accessTokenSecret: 'tokenSecret',
      callbackUrl: 'callback'
    }
    for (const [key, value] of Object.entries(auth)) {
      if (key !== 'type' && value !== undefined) fields[names[key] || key] = value
    }
  }
  return {
    type,
    [type]: Object.entries(fields)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => ({
        key,
        value,
        type: typeof value === 'boolean' ? 'boolean' : typeof value === 'object' ? 'any' : 'string'
      }))
  }
}

export function runtimeAuthToPostman(extension: RuntimeAuthentication, input?: unknown): any {
  const base = input as any
  const attributes = new Map<string, any>()
  if (base?.type === extension.type) {
    for (const attribute of base[extension.type] || []) attributes.set(attribute.key, attribute)
  }
  for (const [key, value] of Object.entries(extension.parameters)) {
    attributes.set(key, {
      key,
      value,
      type: typeof value === 'boolean' ? 'boolean' : typeof value === 'object' ? 'any' : 'string'
    })
  }
  return { type: extension.type, [extension.type]: Array.from(attributes.values()) }
}
