import { enrichmentFixture } from '../../__tests__/testUtils/enrichmentFixtures'
import { clone, requestAt } from '../core/model'
import { executePortmanCollection } from '../execution/nativeRunner'
import { nativeCliReporter, printNativeSummary } from '../execution/nativeReporter'

it('reports checks blocked by a request error as not run', async () => {
  const { collection, op } = enrichmentFixture()
  const original = clone(requestAt(collection.collection, op.itemPath))
  collection.collection.items = []
  collection.operations = {}
  for (let index = 0; index < 5; index++) {
    const item = clone(original)
    item.http!.url = 'https://example.invalid/request' + index
    collection.collection.items.push(item)
    const requestId = 'request' + index
    collection.operations[requestId] = {
      ...clone(op),
      requestId,
      itemPath: [index],
      assertions: Array.from({ length: 5 }, (_, check) => ({
        type: 'status' as const,
        name: 'Check ' + check,
        code: index === 0 && check === 0 ? 201 : 200
      }))
    }
  }
  const lines: string[] = []
  const report = await executePortmanCollection(collection, {
    ...nativeCliReporter(line => lines.push(line), true),
    fetch: (async url => {
      if (String(url).includes('/request4')) throw new Error('Connection refused')
      return new Response('{}', { status: 200 })
    }) as typeof fetch
  })
  expect(report.summary).toEqual({
    requests: 5,
    passed: 3,
    failed: 2,
    assertions: 25,
    failedAssertions: 1,
    notRunAssertions: 5
  })
  expect(report.requests[4].assertions).toEqual(
    Array.from({ length: 5 }, (_, index) => ({
      name: 'Check ' + index,
      passed: false,
      notRun: true
    }))
  )
  expect(lines).toContain('  \x1b[33m– [NOT RUN]\x1b[0m Check 0')
  const table = jest.fn()
  const summary: string[] = []
  printNativeSummary(report, line => summary.push(line), table)
  expect(table).toHaveBeenCalledWith({
    Requests: { Total: 5, Passed: 3, Failed: 2, 'Not run': 0 },
    Assertions: { Total: 25, Passed: 19, Failed: 1, 'Not run': 5 }
  })
  expect(summary.filter(line => /^ {2}\d+\./.test(line))).toHaveLength(2)
})
