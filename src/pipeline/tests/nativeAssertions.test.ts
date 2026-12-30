import { evaluateAssertion } from '../execution/nativeAssertions'
import type { PortmanAssertion } from '../core/model'

it('evaluates structured assertions against responses', () => {
  const response = {
    status: 201,
    elapsedMs: 42,
    headers: { 'content-type': 'application/json' },
    body: { id: 7, tags: ['a', 'b'] },
    text: '{"id":7,"tags":["a","b"]}'
  }
  const assertions: PortmanAssertion[] = [
    { type: 'status', name: 'success', code: '2xx' },
    { type: 'status', name: 'created', code: 201 },
    { type: 'time', name: 'fast', maxMs: 100 },
    { type: 'header', name: 'content', header: 'Content-Type', check: { contains: 'json' } },
    { type: 'body', name: 'id', path: 'id', check: { equals: 7 } },
    { type: 'body', name: 'tags', path: 'tags', check: { length: 2, oneOf: [['a', 'b']] } },
    { type: 'json', name: 'json' },
    {
      type: 'json-schema',
      name: 'schema',
      schema: { type: 'object', required: ['id'], properties: { id: { type: 'integer' } } }
    }
  ]
  expect(assertions.map(assertion => evaluateAssertion(assertion, response))).toEqual(
    assertions.map(assertion => ({ name: assertion.name, passed: true }))
  )
  expect(evaluateAssertion({ type: 'empty', name: 'empty' }, response).passed).toBe(false)
  expect(
    evaluateAssertion(
      { type: 'body', name: 'missing', path: 'missing', check: { exists: true } },
      response
    ).passed
  ).toBe(false)
  expect(
    evaluateAssertion(
      {
        type: 'json-schema',
        name: 'bad schema',
        schema: { type: 'object', required: ['missing'] }
      },
      response
    ).passed
  ).toBe(false)
})

it('fails unsupported checks and invalid schemas without executing custom code', () => {
  const response = { status: 200, elapsedMs: 100, headers: {}, body: { id: 1 }, text: '{"id":1}' }
  expect(evaluateAssertion({ type: 'time', name: 'time', maxMs: 100 }, response).passed).toBe(false)
  expect(
    evaluateAssertion(
      { type: 'body', name: 'custom', path: 'id', check: { custom: 'to.be.true' } },
      response
    )
  ).toMatchObject({ passed: false, error: expect.stringContaining('runtime script engine') })
  expect(
    evaluateAssertion(
      { type: 'json-schema', name: 'invalid', schema: { type: 'not-a-type' } },
      response
    ).passed
  ).toBe(false)
  expect(
    evaluateAssertion(
      { type: 'json-schema', name: 'format', schema: { type: 'string', format: 'unrecognized' } },
      response
    ).passed
  ).toBe(false)
  expect(
    evaluateAssertion(
      {
        type: 'json-schema',
        name: 'modern',
        schema: {
          type: 'object',
          properties: { id: { type: 'integer' } },
          unevaluatedProperties: false
        }
      },
      response
    ).passed
  ).toBe(true)
})

it('reports readable schema and missing header failures', () => {
  const response = { status: 200, elapsedMs: 20, headers: {}, body: {}, text: '{}' }
  expect(
    evaluateAssertion(
      { type: 'json-schema', name: 'schema', schema: { type: 'object', required: ['service'] } },
      response
    )
  ).toEqual({ name: 'schema', passed: false, error: "must have required property 'service'" })
  expect(
    evaluateAssertion(
      { type: 'header', name: 'location', header: 'Operation-Location', check: { exists: true } },
      response
    )
  ).toEqual({ name: 'location', passed: false, error: 'Header Operation-Location is missing' })
  expect(
    evaluateAssertion(
      { type: 'header', name: 'absent', header: 'Operation-Location', check: { exists: false } },
      response
    )
  ).toEqual({ name: 'absent', passed: true })
})
