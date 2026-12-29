import * as chai from 'chai'
import Ajv from 'ajv'
import { createSchemaValidator } from '../core/schemaValidator'
import { renderAssertion, renderScripts, newReport, finish } from '../generators/shared/render'
import { evaluateAssertion } from '../execution/nativeAssertions'
import { enrichmentFixture } from '../../__tests__/testUtils/enrichmentFixtures'
import { withAdditionalProperties } from '../../utils/jsonSchemaAdditionalProperties'
import { CollectionPipeline } from '../pipeline'
import { requestAt } from '../core/model'

it('compiles legacy pattern and patternProperties syntax with a reported fallback', () => {
  const slash = String.fromCharCode(92)
  const patterns = [
    '^[' + slash + 'w-.]+$',
    '^[a-z' + slash + '_]+$',
    '^' + slash + '@?[A-Z]+$',
    '^[A-Z' + slash + ':]+$'
  ]
  for (const [index, pattern] of patterns.entries()) {
    const schema = { type: 'object', patternProperties: { [pattern]: { type: 'integer' } } }
    const { ajv, normalized } = createSchemaValidator(schema)
    const validate = ajv.compile(normalized)
    const key = index === 1 ? 'abc' : 'ABC'
    expect(validate({ [key]: 1 })).toBe(true)
    expect(validate({ [key]: 'wrong' })).toBe(false)
  }
})

it('uses Unicode where possible and standard mode only for incompatible patterns', () => {
  const slash = String.fromCharCode(92)
  const fallback = '^' + slash + '@?[A-Z]+$'
  const schema = {
    type: 'object',
    properties: {
      code: { type: 'string', pattern: fallback },
      letters: { type: 'string', pattern: '^' + slash + 'p{L}+$' }
    }
  }
  const { ajv, normalized, fallbackPatterns, unsupportedPatterns } = createSchemaValidator(schema)
  expect(fallbackPatterns).toEqual([fallback])
  expect(unsupportedPatterns).toEqual([])
  const validate = ajv.compile(normalized)
  expect(validate({ code: '@ABC', letters: 'é' })).toBe(true)
  expect(validate({ code: '@abc', letters: 'é' })).toBe(false)
  expect(validate({ code: 'ABC', letters: '123' })).toBe(false)
  const assertion = { type: 'json-schema' as const, name: 'Schema', schema }
  const response = {
    status: 200,
    elapsedMs: 1,
    headers: {},
    body: { code: '@ABC', letters: 'é' },
    text: ''
  }
  expect(evaluateAssertion(assertion, response).passed).toBe(true)
  for (const runtime of ['postman', 'bruno'] as const) {
    const script = renderAssertion(assertion, runtime)
    const test = (_name: string, fn: () => void) => fn()
    const pm = { test, expect: chai.expect, response: { json: () => response.body } }
    new Function('pm', 'test', 'expect', 'res', script)(pm, test, chai.expect, {
      getBody: () => response.body
    })
  }
  const { collection, op } = enrichmentFixture()
  op.assertions.push(assertion)
  const report = newReport(collection)
  renderScripts(op, 'postman', { format: 'postman' }, report)
  expect(report.issues).toContainEqual(
    expect.objectContaining({ capability: 'schema-pattern-fallback' })
  )
})

it('reports unsupported patterns and respects the export compatibility policy', () => {
  const schema = { type: 'string', pattern: '[' }
  const { collection, op } = enrichmentFixture()
  const assertion = { type: 'json-schema' as const, name: 'Schema', schema }
  op.assertions.push(assertion)
  expect(createSchemaValidator(schema).unsupportedPatterns).toEqual(['['])
  expect(
    evaluateAssertion(assertion, { status: 200, elapsedMs: 1, headers: {}, body: 'x', text: 'x' })
      .passed
  ).toBe(false)
  const strict = newReport(collection)
  renderScripts(op, 'postman', { format: 'postman' }, strict)
  expect(() => finish(strict)).toThrow('Cannot compile schema patterns')
  const warn = newReport(collection)
  renderScripts(op, 'postman', { format: 'postman', compatibility: 'warn' }, warn)
  expect(() => finish(warn)).not.toThrow()
  expect(warn.issues).toContainEqual(
    expect.objectContaining({ severity: 'warning', capability: 'schema-pattern-unsupported' })
  )
})

it.each([
  { additionalProperties: true },
  {},
  { $ref: '#/definitions/Free' },
  { allOf: [{ $ref: '#/definitions/Free' }, { type: 'object' }] },
  { type: ['object', 'null'] }
])('keeps an open anyOf alternative open: %j', branch => {
  const schema = {
    definitions: { Free: { type: 'object' } },
    anyOf: [{ type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] }, branch]
  }
  const validate = new Ajv({ strict: false }).compile(withAdditionalProperties(schema, false))
  expect(validate({ custom: 'value' })).toBe(true)
})

it('preserves each API key scheme on a global value overwrite and keeps public endpoints public', async () => {
  const document: any = {
    openapi: '3.0.3',
    info: { title: 'Keys', version: '1' },
    servers: [{ url: 'https://example.com' }],
    components: {
      securitySchemes: {
        query: { type: 'apiKey', in: 'query', name: 'api_key' },
        header: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
        token: { type: 'http', scheme: 'bearer' }
      }
    },
    security: [{ query: [] }],
    paths: {
      '/users': { get: { operationId: 'users', responses: { '200': { description: 'OK' } } } },
      '/reports': {
        get: {
          operationId: 'reports',
          security: [{ header: [] }],
          responses: { '200': { description: 'OK' } }
        }
      },
      '/bearer': {
        get: {
          operationId: 'bearer',
          security: [{ token: [] }],
          responses: { '200': { description: 'OK' } }
        }
      },
      '/health': {
        get: { operationId: 'health', security: [], responses: { '200': { description: 'OK' } } }
      }
    }
  }
  const pipeline = new CollectionPipeline()
  pipeline.loadOpenApi(document)
  pipeline.convert()
  const collection = pipeline.enrich({
    globals: { securityOverwrites: { apiKey: { value: 'new' } } }
  })
  const auth = (id: string) => {
    const op = Object.values(collection.operations).find(o => o.source?.operationId === id)!
    return { op, auth: requestAt(collection.collection, op.itemPath).http?.auth }
  }
  expect(auth('users').auth).toMatchObject({
    type: 'apikey',
    key: 'api_key',
    placement: 'query',
    value: 'new'
  })
  expect(auth('reports').auth).toMatchObject({
    type: 'apikey',
    key: 'X-API-Key',
    placement: 'header',
    value: 'new'
  })
  expect(auth('health').op.disableAuth).toBe(true)
  expect(auth('health').auth).toBeUndefined()
  expect(auth('bearer').auth).toMatchObject({ type: 'bearer' })
  expect(collection.metadata.issues || []).not.toEqual(
    expect.arrayContaining([expect.objectContaining({ capability: 'security-overwrite' })])
  )
  for (const format of ['postman', 'opencollection', 'bruno-json'] as const) {
    expect(() => pipeline.export({ format })).not.toThrow()
    expect(() => pipeline.export({ format, compatibility: 'warn' })).not.toThrow()
  }
  const seen: { url: string; key: string | null }[] = []
  let bearerHeader: string | null = null
  const report = await import('../execution/nativeRunner').then(({ executePortmanCollection }) =>
    executePortmanCollection(collection, {
      variables: { bearerToken: 'original-bearer' },
      fetch: (async (url: any, init: any) => {
        seen.push({ url: String(url), key: new Headers(init.headers).get('X-API-Key') })
        if (String(url).endsWith('/bearer'))
          bearerHeader = new Headers(init.headers).get('Authorization')
        return new Response('', { status: 200 })
      }) as typeof fetch
    })
  )
  expect(report.requests.filter(request => request.outcome === 'error')).toEqual([])
  expect(bearerHeader).toBe('Bearer original-bearer')
  expect(seen).toContainEqual({ url: 'https://example.com/users?api_key=new', key: null })
  expect(seen).toContainEqual({ url: 'https://example.com/reports', key: 'new' })
  expect(seen).toContainEqual({ url: 'https://example.com/health', key: null })
})
