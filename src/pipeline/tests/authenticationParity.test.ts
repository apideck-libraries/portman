import path from 'path'
import os from 'os'
import fs from '../../utils/filesystem'
import { Portman } from '../../Portman'
import type { SecurityOverwrite } from '../../types'

const schemes: Record<string, SecurityOverwrite> = {
  bearer: { bearer: { token: '{{customToken}}' } },
  basic: { basic: { username: 'alice', password: 'secret' } },
  apiKey: { apiKey: { key: 'X-Key', value: 'secret', in: 'header' } },
  queryKey: { apikey: { key: 'key', value: 'secret', in: 'query' } },
  digest: {
    digest: [
      { key: 'username', value: 'alice' },
      { key: 'password', value: 'secret' }
    ]
  },
  ntlm: {
    ntlm: [
      { key: 'username', value: 'alice' },
      { key: 'password', value: 'secret' },
      { key: 'domain', value: 'domain' }
    ]
  },
  awsv4: {
    awsv4: [
      { key: 'accessKey', value: 'key' },
      { key: 'secretKey', value: 'secret' },
      { key: 'region', value: 'eu' },
      { key: 'service', value: 's3' }
    ]
  },
  oauth1: {
    oauth1: [
      { key: 'consumerKey', value: 'key' },
      { key: 'consumerSecret', value: 'secret' },
      { key: 'token', value: 'token' }
    ]
  },
  oauth2: {
    oauth2: [
      { key: 'grant_type', value: 'client_credentials' },
      { key: 'clientId', value: 'client' },
      { key: 'clientSecret', value: 'secret' },
      { key: 'accessToken', value: 'token' }
    ]
  },
  hawk: {
    hawk: [
      { key: 'id', value: 'id' },
      { key: 'authKey', value: 'secret' }
    ]
  },
  remove: { remove: true }
}

const spec = {
  openapi: '3.0.3',
  info: { title: 'Authentication parity', version: '1' },
  servers: [{ url: 'https://example.com' }],
  components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } } },
  security: [{ bearerAuth: [] }],
  paths: Object.fromEntries(
    [...Object.keys(schemes), 'public', 'inherited'].map(id => [
      '/' + id,
      {
        get: {
          operationId: id,
          summary: id,
          ...(id === 'public' ? { security: [] } : {}),
          responses: { '200': { description: 'OK' } }
        }
      }
    ])
  )
}

function effectiveAuth(collection: any): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  const visit = (items: any[], inherited: any): void => {
    for (const item of items || []) {
      const auth = item.auth || inherited
      if (item.item) visit(item.item, auth)
      else {
        const effective = item.request.auth || auth
        result[item.name] =
          !effective || effective.type === 'noauth'
            ? null
            : {
                type: effective.type,
                attributes: Object.fromEntries(
                  (effective[effective.type] || []).map((a: any) => [a.key, a.value])
                )
              }
      }
    }
  }
  visit(collection.item, collection.auth)
  return result
}

async function compare(config: unknown) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-auth-parity-'))
  await fs.writeJson(path.join(root, 'spec.json'), spec)
  await fs.writeJson(path.join(root, 'config.json'), config)
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  try {
    const run = async (method: 'run' | 'runOpenCollection') => {
      const output = path.join(root, method + '.json')
      const portman = new Portman({
        oaLocal: path.join(root, 'spec.json'),
        portmanConfigPath: path.join(root, 'config.json'),
        portmanConfigFile: path.join(root, 'config.json'),
        postmanConfigPath: path.resolve('postman-config.default.json'),
        output,
        runNewman: false,
        syncPostman: false,
        includeTests: true
      })
      await portman[method]()
      return effectiveAuth(await fs.readJson(output))
    }
    return { legacy: await run('run'), next: await run('runOpenCollection') }
  } finally {
    log.mockRestore()
    warn.mockRestore()
    await fs.remove(root)
  }
}

let requestComparison: Awaited<ReturnType<typeof compare>>
beforeAll(async () => {
  requestComparison = await compare({
    overwrites: Object.entries(schemes).map(([id, setting]) => ({
      openApiOperationId: id,
      overwriteRequestSecurity: setting
    }))
  })
}, 120000)

it.each(Object.keys(schemes).filter(id => id !== 'remove'))(
  'compares effective request authentication for %s',
  id => {
    expect(requestComparison.next[id]).toEqual(requestComparison.legacy[id])
  }
)

it('keeps removed and public request authentication disabled', () => {
  expect(requestComparison.next.remove).toBeNull()
  expect(requestComparison.next.public).toBeNull()
  expect(requestComparison.next.inherited).toEqual(requestComparison.legacy.inherited)
})

it.each([
  { bearer: { token: '{{customToken}}' } },
  { basic: { username: 'alice', password: 'secret' } },
  { apiKey: { key: 'X-Key', value: 'secret', in: 'header' } },
  {
    digest: [
      { key: 'username', value: 'alice' },
      { key: 'password', value: 'secret' }
    ]
  },
  { remove: true }
])(
  'compares collection security overwrites %j',
  async securityOverwrites => {
    const { legacy, next } = await compare({ globals: { securityOverwrites } })
    expect(next.inherited).toEqual(legacy.inherited)
    // Public operations must never inherit credentials, even when legacy does.
    expect(next.public).toBeNull()
  },
  120000
)
