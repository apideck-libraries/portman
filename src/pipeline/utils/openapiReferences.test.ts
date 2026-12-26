import { operationFor, resolveRef } from './openapiReferences'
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

it('looks up operations by path and case-insensitive method', () => {
  expect(operationFor(document, { path: '/users/{id}', method: 'GET' })?.tags).toEqual(['Users'])
  expect(operationFor(document, { path: '/users/{id}', method: 'post' })).toBeUndefined()
  expect(operationFor(undefined, { path: '/users/{id}', method: 'GET' })).toBeUndefined()
  expect(operationFor(document, undefined)).toBeUndefined()
})
