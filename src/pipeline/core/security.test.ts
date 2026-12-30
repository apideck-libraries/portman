import { advancedSecurity } from './security'
import type { SecurityOverwrite } from '../../types'

it.each([
  [
    'digest',
    { username: 'alice', password: 'secret' },
    { type: 'digest', username: 'alice', password: 'secret' }
  ],
  [
    'ntlm',
    { username: 'alice', password: 'secret', domain: 'domain' },
    { type: 'ntlm', username: 'alice', password: 'secret', domain: 'domain' }
  ],
  [
    'awsv4',
    {
      accessKey: 'key',
      secretKey: 'secret',
      sessionToken: 'session',
      service: 's3',
      region: 'eu',
      profileName: 'dev'
    },
    {
      type: 'awsv4',
      accessKeyId: 'key',
      secretAccessKey: 'secret',
      sessionToken: 'session',
      service: 's3',
      region: 'eu',
      profileName: 'dev'
    }
  ],
  [
    'oauth1',
    {
      consumerKey: 'key',
      consumerSecret: 'secret',
      token: 'token',
      tokenSecret: 'tokenSecret',
      callback: 'https://example.com',
      signatureMethod: 'HMAC-SHA1'
    },
    {
      type: 'oauth1',
      consumerKey: 'key',
      consumerSecret: 'secret',
      accessToken: 'token',
      accessTokenSecret: 'tokenSecret',
      callbackUrl: 'https://example.com',
      signatureMethod: 'HMAC-SHA1'
    }
  ]
] as const)('maps %s attributes to OpenCollection authentication', (type, parameters, expected) => {
  const setting = {
    [type]: Object.entries(parameters).map(([key, value]) => ({ key, value }))
  } as SecurityOverwrite
  expect(advancedSecurity(setting)).toEqual({ auth: expected, runtimeAuth: undefined })
})

it.each([
  ['client_credentials', 'client_credentials'],
  ['password', 'resource_owner_password_credentials'],
  ['authorization_code', 'authorization_code'],
  ['implicit', 'implicit']
])('maps OAuth 2 grant %s', (grant, flow) => {
  const result = advancedSecurity({
    oauth2: [
      { key: 'grant_type', value: grant },
      { key: 'clientId', value: 'client' },
      { key: 'clientSecret', value: 'secret' },
      { key: 'client_authentication', value: 'body' },
      { key: 'authUrl', value: 'https://example.com/auth' },
      { key: 'accessTokenUrl', value: 'https://example.com/token' },
      { key: 'refreshTokenUrl', value: 'https://example.com/refresh' },
      { key: 'redirect_uri', value: 'https://example.com/callback' },
      { key: 'scope', value: 'read' },
      { key: 'state', value: 'state' },
      { key: 'username', value: 'alice' },
      { key: 'password', value: 'secret' },
      { key: 'usePkce', value: true },
      { key: 'codeChallengeMethod', value: 'S256' }
    ]
  })
  expect(result).toEqual({
    auth: {
      type: 'oauth2',
      flow,
      credentials: { clientId: 'client', clientSecret: 'secret', placement: 'body' },
      authorizationUrl: 'https://example.com/auth',
      accessTokenUrl: 'https://example.com/token',
      refreshTokenUrl: 'https://example.com/refresh',
      callbackUrl: 'https://example.com/callback',
      scope: 'read',
      state: 'state',
      resourceOwner: { username: 'alice', password: 'secret' },
      pkce: { disabled: false, method: 'S256' }
    },
    runtimeAuth: undefined
  })
})

it('preserves existing fields when updating the same scheme', () => {
  expect(
    advancedSecurity(
      { digest: [{ key: 'password', value: 'new' }] },
      {
        type: 'digest',
        username: 'alice',
        password: 'old'
      }
    )
  ).toEqual({
    auth: { type: 'digest', username: 'alice', password: 'new' },
    runtimeAuth: undefined
  })
})

it.each([
  [{ hawk: [{ key: 'id', value: 'id' }] }, 'hawk', { id: 'id' }],
  [{ edgegrid: [{ key: 'clientToken', value: 'token' }] }, 'edgegrid', { clientToken: 'token' }],
  [{ other: { type: 'custom', secret: 'value' } }, 'custom', { secret: 'value' }],
  [{ oauth2: [{ key: 'grant_type', value: 'unknown' }] }, 'oauth2', { grant_type: 'unknown' }]
] as const)('retains runtime-only authentication parameters', (setting, type, parameters) => {
  expect(advancedSecurity(setting as SecurityOverwrite)).toEqual({
    runtimeAuth: { runtime: 'postman', type, parameters }
  })
})

it('retains extra attributes alongside mapped authentication', () => {
  expect(
    advancedSecurity({
      digest: [
        { key: 'username', value: 'alice' },
        { key: 'nonce', value: 'n' }
      ]
    })
  ).toEqual({
    auth: { type: 'digest', username: 'alice' },
    runtimeAuth: {
      runtime: 'postman',
      type: 'digest',
      parameters: { username: 'alice', nonce: 'n' }
    }
  })
  expect(advancedSecurity({})).toBeUndefined()
})

it('maps OAuth header authentication and preserves existing flow settings', () => {
  const result = advancedSecurity(
    {
      oauth2: [
        { key: 'client_authentication', value: 'header' },
        { key: 'clientId', value: 'new-client' },
        { key: 'accessToken', value: 'token' }
      ]
    },
    {
      type: 'oauth2',
      flow: 'client_credentials',
      credentials: { clientId: 'old', clientSecret: 'secret' }
    }
  )
  expect(result?.auth).toEqual({
    type: 'oauth2',
    flow: 'client_credentials',
    credentials: { clientId: 'new-client', clientSecret: 'secret', placement: 'basic_auth_header' }
  })
  expect(result?.runtimeAuth?.parameters).toMatchObject({ accessToken: 'token' })
})
