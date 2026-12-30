import fs from 'fs'
import os from 'os'
import path from 'path'
import { Portman } from '../../Portman'
import { enrichmentFixture, fixtureDocument } from '../../__tests__/testUtils/enrichmentFixtures'
import { clone, requestAt } from '../core/model'
import { enrichCollection } from '../core/enrich'
import { createVariationBuilder } from '../core/variations/createVariationBuilder'
import { applyValueReplacements } from '../core/globals/applyValueReplacements'
import { BrunoOpenApiConverter } from '../input/openapi'
import { OpenCollectionPlugin } from '../generators/opencollection'

it('applies variable casing to generated collection and request auth', () => {
  const { collection, http } = enrichmentFixture()
  collection.collection.request = { auth: { type: 'bearer', token: '{{bearerToken}}' } }
  http.auth = { type: 'bearer', token: '{{bearerToken}}' }
  const result = enrichCollection(collection, { globals: { variableCasing: 'snakeCase' } })
  expect(requestAt(result.collection, [0]).http?.auth).toEqual({
    type: 'bearer',
    token: '{{bearer_token}}'
  })
  expect(result.collection.request?.auth).toEqual({ type: 'bearer', token: '{{bearer_token}}' })
})

it('preserves explicitly configured auth variable names', () => {
  const { collection, op, http } = enrichmentFixture()
  op.inheritedAuth = true
  http.auth = { type: 'bearer', token: '{{externalToken}}' }
  const result = enrichCollection(collection, {
    globals: {
      variableCasing: 'snakeCase',
      securityOverwrites: { bearer: { token: '{{externalToken}}' } }
    }
  })
  expect(result.collection.request?.auth).toEqual({ type: 'bearer', token: '{{externalToken}}' })
  expect(requestAt(result.collection, [0]).http?.auth).toEqual({
    type: 'bearer',
    token: '{{externalToken}}'
  })
})

it('keeps generated request auth aligned with cased environment variables', () => {
  const { collection, http } = enrichmentFixture()
  http.auth = { type: 'bearer', token: '{{bearerToken}}' }
  const result = enrichCollection(collection, {
    globals: { variableCasing: 'snakeCase', collectionVariables: { bearer_token: 'secret' } }
  })
  expect(requestAt(result.collection, [0]).http?.auth).toEqual({
    type: 'bearer',
    token: '{{bearer_token}}'
  })
  expect(result.collection.request?.variables).toContainEqual({
    name: 'bearer_token',
    value: 'secret'
  })
})

it('resolves generated bearer auth from a snakeCase env file with public operations', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portman-auth-casing-'))
  const previous = process.env.PORTMAN_BEARER_TOKEN
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  try {
    delete process.env.PORTMAN_BEARER_TOKEN
    const spec = {
      openapi: '3.0.3',
      info: { title: 'Auth', version: '1' },
      servers: [{ url: 'https://example.invalid' }],
      components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } } },
      security: [{ bearer: [] }],
      paths: {
        '/secure': { get: { summary: 'Secure', responses: { '200': { description: 'OK' } } } },
        '/public': { get: { security: [], responses: { '200': { description: 'OK' } } } }
      }
    }
    const specFile = path.join(dir, 'spec.json')
    const configFile = path.join(dir, 'config.json')
    const envFile = path.join(dir, '.env')
    fs.writeFileSync(specFile, JSON.stringify(spec))
    fs.writeFileSync(
      configFile,
      JSON.stringify({ version: 1, globals: { variableCasing: 'snakeCase' } })
    )
    fs.writeFileSync(envFile, 'PORTMAN_BEARER_TOKEN=test-secret\n')
    const portman = new Portman({
      oaLocal: specFile,
      portmanConfigPath: configFile,
      portmanConfigFile: configFile,
      envFile,
      output: path.join(dir, 'collection.json'),
      format: 'postman'
    })
    await portman.runOpenCollection()
    const output = JSON.parse(fs.readFileSync(path.join(dir, 'collection.json'), 'utf8'))
    const requests = (items: any[]): any[] =>
      items.flatMap(item => (item.item ? requests(item.item) : [item]))
    const secure = requests(output.item).find(item => item.request?.auth?.type === 'bearer')
    expect(secure).toBeDefined()
    expect(secure.request.auth.bearer.find((entry: any) => entry.key === 'token').value).toBe(
      '{{bearer_token}}'
    )
    expect(output.variable).toContainEqual(
      expect.objectContaining({ key: 'bearer_token', value: 'test-secret' })
    )
  } finally {
    if (previous === undefined) delete process.env.PORTMAN_BEARER_TOKEN
    else process.env.PORTMAN_BEARER_TOKEN = previous
    log.mockRestore()
    warn.mockRestore()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

it('preserves runtime authentication and no-auth flags on variations', () => {
  const { collection, op } = enrichmentFixture()
  op.runtimeAuth = { runtime: 'postman', type: 'hawk', parameters: { authId: 'id' } }
  op.disableAuth = true
  const folder: any = { items: [] }
  collection.collection.items!.push(folder)
  createVariationBuilder(collection, {}, fixtureDocument)(
    op,
    { name: 'Variation', tests: {} },
    folder,
    [1],
    {}
  )
  const variation = Object.values(collection.operations).find(candidate => candidate !== op)!
  expect(variation.runtimeAuth).toEqual(op.runtimeAuth)
  expect(variation.runtimeAuth).not.toBe(op.runtimeAuth)
  expect(variation.disableAuth).toBe(true)
})

it('exports a no-auth request without inherited credentials', () => {
  const collection = new BrunoOpenApiConverter().convert(fixtureDocument)
  const op = Object.values(collection.operations)[0]
  collection.collection.request ||= {}
  collection.collection.request.auth = { type: 'bearer', token: '{{token}}' }
  const original = clone(requestAt(collection.collection, op.itemPath))
  const secondIndex = collection.collection.items!.push(original) - 1
  collection.operations.other = {
    ...clone(op),
    requestId: 'other',
    itemPath: [secondIndex],
    disableAuth: true
  }
  const result = new OpenCollectionPlugin().export(collection, { format: 'opencollection' })
    .data as any
  expect(result.request?.auth).toBeUndefined()
  expect(requestAt(result, op.itemPath).http?.auth).toEqual({ type: 'bearer', token: '{{token}}' })
  expect(requestAt(result, [secondIndex]).http?.auth).toBeUndefined()
})

it('keeps numeric variables typed and converts HTTP fields to strings', () => {
  const { collection, op, http } = enrichmentFixture()
  collection.collection.request = { variables: [{ name: 'count', value: '1' }] }
  applyValueReplacements(collection, [op], { keyValueReplacements: { count: 42, 'X-Test': 123 } })
  expect(collection.collection.request.variables?.[0].value).toEqual({ type: 'number', data: '42' })
  expect(http.headers?.[0].value).toBe('123')
})
