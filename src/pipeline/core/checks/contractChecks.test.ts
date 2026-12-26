import { applyMediaPreferences, contractAssertions, responseFor } from './contractChecks'
import { enrichmentFixture, fixtureDocument } from '../../../__tests__/testUtils/enrichmentFixtures'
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
