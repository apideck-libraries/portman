import { applyMediaPreferences, contractAssertions, responseFor } from './contractChecks'
import { enrichmentFixture, fixtureDocument } from '../../../__tests__/testUtils/enrichmentFixtures'
import { evaluateAssertion } from '../../execution/nativeAssertions'
const operation = (fixtureDocument as any).paths['/users/{id}'].post

it('selects a matching response and content type', () => {
  expect(
    responseFor(operation, { openApiResponse: '200::application/json' }, fixtureDocument)
  ).toMatchObject({ code: 200, contentType: 'application/json' })
  expect(responseFor(operation, { openApiResponse: '404' }, fixtureDocument)).toBeUndefined()
})

it('sets request and response media headers', () => {
  const { collection, op, http } = enrichmentFixture()
  applyMediaPreferences(
    collection,
    op,
    { openApiRequest: 'application/json', openApiResponse: '200::application/json' },
    fixtureDocument
  )
  expect(http.headers).toEqual(
    expect.arrayContaining([
      { name: 'Content-Type', value: 'application/json' },
      { name: 'Accept', value: 'application/json' }
    ])
  )
})

it('adds enabled contract assertions and marks the operation', () => {
  const { op } = enrichmentFixture()
  contractAssertions(
    op,
    {
      statusSuccess: { enabled: true },
      schemaValidation: { enabled: true },
      headersPresent: { enabled: true }
    },
    fixtureDocument
  )
  expect(op.assertions.map(assertion => assertion.type)).toEqual([
    'status',
    'json-schema',
    'header'
  ])
  expect(op.hasContractTests).toBe(true)
})

it('skips assertions for a missing requested response', () => {
  const { op } = enrichmentFixture()
  contractAssertions(op, { openApiResponse: '404', statusCode: { enabled: true } }, fixtureDocument)
  expect(op.assertions).toEqual([])
})

it('generates success range checks for an OpenAPI 2XX response', () => {
  const document = JSON.parse(JSON.stringify(fixtureDocument))
  document.paths['/users/{id}'].post.responses = {
    '2XX': {
      description: 'Success',
      content: { 'application/json': { schema: { type: 'object' } } }
    }
  }
  const { op } = enrichmentFixture()
  expect(responseFor(document.paths['/users/{id}'].post, {}, document)).toMatchObject({
    code: '2xx'
  })
  contractAssertions(
    op,
    {
      statusSuccess: { enabled: true },
      statusCode: { enabled: true },
      schemaValidation: { enabled: true }
    },
    document
  )
  expect(op.assertions).toEqual([
    { type: 'status', name: 'Status code is 2xx', code: '2xx' },
    { type: 'status', name: 'Response status code is 2xx', code: '2xx' },
    { type: 'json-schema', name: 'Schema is valid', schema: { type: 'object' } }
  ])
  for (const [status, passed] of [
    [199, false],
    [200, true],
    [299, true],
    [300, false],
    [500, false]
  ] as const) {
    expect(
      evaluateAssertion(op.assertions[0], {
        status,
        elapsedMs: 1,
        headers: {},
        body: {},
        text: '{}'
      }).passed
    ).toBe(passed)
  }
})

it('honors an explicit status code override for a 2XX response', () => {
  const document = JSON.parse(JSON.stringify(fixtureDocument))
  document.paths['/users/{id}'].post.responses = { '2XX': { description: 'Success' } }
  const { op } = enrichmentFixture()
  contractAssertions(
    op,
    {
      openApiResponse: '2XX',
      statusCode: { enabled: true, code: 201 }
    },
    document
  )
  expect(op.assertions).toEqual([
    { type: 'status', name: 'Response status code is 201', code: 201 }
  ])
})
