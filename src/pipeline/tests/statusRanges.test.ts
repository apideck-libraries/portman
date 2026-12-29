import { enrichmentFixture, fixtureDocument } from '../../__tests__/testUtils/enrichmentFixtures'
import { clone } from '../core/model'
import { contractAssertions, responseFor } from '../core/checks/contractChecks'
import { evaluateAssertion } from '../execution/nativeAssertions'
import { renderAssertion } from '../generators/shared/render'
import * as chai from 'chai'

it.each([1, 2, 3, 4, 5])('checks the full %iXX response range in every runtime', group => {
  const document = clone(fixtureDocument) as any
  const operation = document.paths['/users/{id}'].post
  const key = group + 'XX'
  const range = group + 'xx'
  operation.responses = { [key]: { description: 'Range' } }
  const { op } = enrichmentFixture()
  expect(responseFor(operation, {}, document)).toMatchObject({ code: range })
  contractAssertions(
    op,
    {
      statusSuccess: { enabled: true },
      statusCode: { enabled: true }
    },
    document
  )
  expect(op.assertions.filter(a => a.type === 'status').map(a => a.code)).toEqual(
    group === 2 ? ['2xx', '2xx'] : [range]
  )
  const assertion = op.assertions[op.assertions.length - 1]
  expect(assertion.name).toBe('Response status code is ' + range)
  const minimum = group * 100
  for (const [status, passed] of [
    [minimum - 1, false],
    [minimum, true],
    [minimum + 99, true],
    [minimum + 100, false]
  ] as const) {
    expect(
      evaluateAssertion(assertion, {
        status,
        elapsedMs: 1,
        headers: {},
        body: {},
        text: '{}'
      }).passed
    ).toBe(passed)
    for (const runtime of ['postman', 'bruno'] as const) {
      const script = renderAssertion(assertion, runtime)
      const run = () => {
        const test = (_name: string, fn: () => void) => fn()
        const pm = { test, expect: chai.expect, response: { code: status } }
        const res = { getStatus: () => status }
        new Function('pm', 'test', 'expect', 'res', script)(pm, test, chai.expect, res)
      }
      if (passed) expect(run).not.toThrow()
      else expect(run).toThrow()
    }
  }
})

it('prefers an explicit response over its range when selecting a numeric code', () => {
  const operation = {
    responses: {
      '4XX': { description: 'Client error' },
      '404': { description: 'Not found' },
      default: { description: 'Fallback' }
    }
  }
  expect(responseFor(operation, { openApiResponse: '404' })).toMatchObject({ code: 404 })
  expect(responseFor(operation, { openApiResponse: '403' })).toMatchObject({ code: '4xx' })
  expect(responseFor(operation, { openApiResponse: '4XX' })).toMatchObject({ code: '4xx' })
  expect(responseFor(operation, { openApiResponse: 'default' })?.response.description).toBe(
    'Fallback'
  )
})
