import { enrichmentFixture, fixtureDocument } from '../../__tests__/testUtils/enrichmentFixtures'
import { clone } from '../core/model'
import { enrichCollection } from '../core/enrich'
import { responseFor } from '../core/checks/contractChecks'
import { fuzzCases } from '../core/fuzz'

it.each(['302', 'default'])('supports an operation with only a %s response', code => {
  const { collection } = enrichmentFixture()
  const document = clone(fixtureDocument) as any
  const operation = document.paths['/users/{id}'].post
  operation.responses = { [code]: { description: 'Redirect or fallback' } }
  expect(responseFor(operation, {}, document)).toBeDefined()
  const result = enrichCollection(
    collection,
    {
      tests: {
        contractTests: [{ openApiOperationId: 'updateUser', statusCode: { enabled: true } }]
      }
    },
    document
  )
  expect(result.operations.req_1.assertions).toHaveLength(code === '302' ? 1 : 0)
})

it('skips missing responses in contract tests and variations', () => {
  const { collection } = enrichmentFixture()
  const result = enrichCollection(
    collection,
    {
      tests: {
        contractTests: [
          {
            openApiOperationId: 'updateUser',
            openApiResponse: '404',
            statusCode: { enabled: true }
          }
        ],
        variationTests: [
          {
            openApiOperationId: 'updateUser',
            variations: [{ name: 'Missing', openApiResponse: '404', tests: {} }]
          }
        ]
      }
    },
    fixtureDocument
  )
  expect(Object.keys(result.operations)).toEqual(['req_1'])
  expect(result.operations.req_1.assertions).toEqual([])
  expect(result.metadata.issues?.filter(issue => issue.severity === 'warning')).toHaveLength(2)
})

it('continues when a wildcard request media selection reaches an operation without a body', () => {
  const { collection, http } = enrichmentFixture()
  const document = clone(fixtureDocument) as any
  delete document.paths['/users/{id}'].post.requestBody
  const result = enrichCollection(
    collection,
    {
      tests: {
        contractTests: [
          {
            openApiOperationId: 'updateUser',
            openApiRequest: '*/*',
            statusCode: { enabled: true }
          }
        ]
      }
    },
    document
  )
  expect(result.operations.req_1.assertions).toHaveLength(1)
  expect(result.metadata.issues).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ severity: 'warning', capability: 'contract-selection' })
    ])
  )
  expect(http.body).toBeDefined()
})

it('generates large fuzz values and warns for extreme allocations without stopping', () => {
  const variation = {
    name: 'Fuzz',
    tests: {},
    fuzzing: [{ requestQueryParams: [{ maxLengthFields: { enabled: true } }] }]
  }
  const request = { params: [{ type: 'query', name: 'q', value: 'a' }] }
  const warn = jest.fn()
  const operation = (maxLength: number) => ({
    parameters: [{ in: 'query', name: 'q', schema: { maxLength } }]
  })
  const cases = fuzzCases(variation, operation(100_001), {}, request, undefined, warn)
  expect((cases[0].overwrite.overwriteRequestQueryParams as any)[0].value).toHaveLength(100_002)
  expect(warn).not.toHaveBeenCalled()
  expect(fuzzCases(variation, operation(20_000_000), {}, request, undefined, warn)).toEqual([])
  expect(warn).toHaveBeenCalledTimes(1)
})
