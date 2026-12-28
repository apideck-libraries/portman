import { operationFor, resolveRef, resolveReference } from './openapiReferences'
import type { OpenApiDocument } from '../core/model'

const document = {
  openapi: '3.0.3',
  info: { title: 'API', version: '1' },
  paths: { '/users/{id}': { get: { operationId: 'getUser', tags: ['Users'] } } },
  components: {
    schemas: { 'a/b~c': { type: 'string' }, alias: { $ref: '#/components/schemas/a~1b~0c' } }
  }
} as unknown as OpenApiDocument

it('resolves local JSON Pointers one step at a time', () => {
  expect(resolveRef(document, '#')).toBe(document)
  expect(resolveRef(document, '#/components/schemas/a~1b~0c')).toEqual({ type: 'string' })
  expect(resolveRef(document, '#/components/schemas/alias')).toEqual({
    $ref: '#/components/schemas/a~1b~0c'
  })
  expect(resolveRef(document, '#/missing')).toBeUndefined()
  expect(resolveRef(document, 'other.yaml#/schema')).toBeUndefined()
})

it('decodes pointer names and safely resolves aliases and cycles', () => {
  const doc = {
    components: {
      schemas: {
        'Foo Bar': { type: 'string' },
        alias: { $ref: '#/components/schemas/Foo%20Bar' },
        cycle: { $ref: '#/components/schemas/cycle' }
      }
    }
  }
  expect(resolveRef(doc, '#/components/schemas/Foo%20Bar')).toEqual({ type: 'string' })
  expect(resolveReference({ $ref: '#/components/schemas/alias' }, doc)).toEqual({ type: 'string' })
  expect(resolveReference({ $ref: '#/components/schemas/cycle' }, doc)).toBeUndefined()
  expect(resolveReference({ $ref: '#/missing' }, doc)).toBeUndefined()
  expect(resolveRef(doc, '#/bad%ZZ')).toBeUndefined()
  expect(resolveRef(doc, '#/constructor')).toBeUndefined()
})

it('looks up operations by path and case-insensitive method', () => {
  expect(operationFor(document, { path: '/users/{id}', method: 'GET' })?.tags).toEqual(['Users'])
  expect(operationFor(document, { path: '/users/{id}', method: 'post' })).toBeUndefined()
  expect(operationFor(undefined, { path: '/users/{id}', method: 'GET' })).toBeUndefined()
  expect(operationFor(document, undefined)).toBeUndefined()
})
