import { Portman } from '../../Portman'
import {
  nativeCliReporter,
  printNativeBanner,
  printNativeSummary
} from '../execution/nativeReporter'

it('prints a plain ASCII Portman banner', () => {
  const lines: string[] = []
  printNativeBanner(line => lines.push(line))
  expect(lines).toHaveLength(4)
  expect(lines[0].split('\n')).toHaveLength(5)
  expect(lines[0]).toMatch(/^[\x20-\x7e\n]+$/)
  expect(lines.slice(1)).toEqual(['\n' + '='.repeat(60), 'Test suite results', '='.repeat(60)])
})

it('groups requests by their folder path without repeating the same heading', async () => {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Folders', version: '1' },
    servers: [{ url: 'https://example.invalid' }],
    paths: {
      '/one': { get: { tags: ['Users'], responses: { '200': { description: 'OK' } } } },
      '/two': { get: { tags: ['Users'], responses: { '200': { description: 'OK' } } } },
      '/three': { get: { tags: ['Billing'], responses: { '200': { description: 'OK' } } } }
    }
  })
  portman.convert({ folderStrategy: 'Tags' })
  portman.enrich({})
  const lines: string[] = []
  const report = await portman.execute({
    ...nativeCliReporter(line => lines.push(line), false),
    fetch: (async () => new Response('{}')) as typeof fetch
  })
  expect(report.requests.map(request => request.folderPath)).toEqual([
    ['Users'],
    ['Users'],
    ['Billing']
  ])
  expect(lines.filter(line => line.includes('=== Folder:'))).toEqual([
    '\n=== Folder: Users ===',
    '\n=== Folder: Billing ==='
  ])
})

it('shows nested folder paths and returns to the collection root', () => {
  const lines: string[] = []
  const reporter = nativeCliReporter(line => lines.push(line), false)
  const request = {
    requestId: '1',
    name: 'Request',
    method: 'GET',
    outcome: 'passed' as const,
    status: 200,
    elapsedMs: 1,
    assertions: []
  }
  reporter.onRequestComplete?.({ ...request, folderPath: ['Users', 'Admin'] })
  reporter.onRequestComplete?.(request)
  expect(lines).toContain('\n=== Folder: Users / Admin ===')
  expect(lines).toContain('\n=== Collection root ===')
})

it('colors check labels with basic ANSI codes when enabled', () => {
  const lines: string[] = []
  const reporter = nativeCliReporter(line => lines.push(line), true)
  reporter.onRequestComplete?.({
    requestId: '1',
    name: 'Request',
    method: 'GET',
    outcome: 'failed',
    status: 200,
    elapsedMs: 10,
    assertions: [
      { name: 'success', passed: true },
      { name: 'failure', passed: false, error: 'Missing header' }
    ]
  })
  expect(lines).toContain('\n[GET] Request | \x1b[30;42m HTTP 200 \x1b[0m | 10 ms')
  expect(lines).toContain('  \x1b[32m✓ [PASS]\x1b[0m success')
  expect(lines).toContain('  \x1b[31m✗ [FAIL]\x1b[0m failure')
  expect(lines).toContain('    Missing header')
})

it('reports requests as they complete and summarizes named failures', async () => {
  const portman = new Portman()
  portman.loadOpenApi({
    openapi: '3.0.3',
    info: { title: 'Reporting', version: '1' },
    servers: [{ url: 'https://example.invalid' }],
    paths: {
      '/first': { get: { operationId: 'first', responses: { '200': { description: 'OK' } } } },
      '/second': { get: { operationId: 'second', responses: { '200': { description: 'OK' } } } },
      '/offline': { get: { operationId: 'offline', responses: { '200': { description: 'OK' } } } }
    }
  })
  portman.convert()
  const collection = portman.enrich({
    tests: {
      contractTests: [
        { openApiOperationId: 'first', statusSuccess: { enabled: true } },
        { openApiOperationId: 'second', statusCode: { enabled: true, code: 404 } }
      ]
    }
  })
  const lines: string[] = []
  const write = (line: string) => lines.push(line)
  const report = await portman.execute({
    ...nativeCliReporter(write),
    fetch: (async url => {
      if (String(url).includes('/offline')) throw new Error('network')
      return new Response('{}', { status: 200 })
    }) as typeof fetch
  })
  expect(collection.metadata.name).toBe('Reporting')
  expect(lines.join('\n')).toContain('[GET]')
  expect(lines.join('\n')).toContain('✓ [PASS]')
  expect(lines.join('\n')).toContain('✗ [FAIL]')
  expect(lines.join('\n')).toContain('Expected status 404, received 200')
  expect(lines).toContain('    Expected status 404, received 200')
  expect(lines.join('\n')).toContain('[ERROR] HTTP request failed')
  expect(report.summary).toMatchObject({
    requests: 3,
    passed: 1,
    failed: 2,
    assertions: 2,
    failedAssertions: 1
  })
  expect(JSON.parse(JSON.stringify(report)).requests[1].assertions[0].error).toBe(
    'Expected status 404, received 200'
  )
  const summary: string[] = []
  const table = jest.fn()
  printNativeSummary(report, line => summary.push(line), table)
  expect(summary).toContain('Portman run: Reporting')
  expect(table).toHaveBeenCalledWith({
    Requests: { Total: 3, Passed: 1, Failed: 2, 'Not run': 0 },
    Assertions: { Total: 2, Passed: 1, Failed: 1, 'Not run': 0 }
  })
  expect(summary.join('\n')).toContain(report.requests[1].assertions[0].name)
  expect(summary.join('\n')).toContain('Expected status 404, received 200')
  expect(summary.join('\n')).toContain('HTTP request failed')
  const failureLines = summary.filter(line => /^ {2}\d+\./.test(line))
  expect(failureLines).toHaveLength(2)
  expect(summary.indexOf(failureLines[1])).toBe(summary.indexOf(failureLines[0]) + 1)
  expect(summary[summary.length - 1]).toBe('')
})

it('summarizes response times without counting requests that received no response', () => {
  const lines: string[] = []
  printNativeSummary(
    {
      collection: 'Timing',
      summary: {
        requests: 3,
        passed: 2,
        failed: 1,
        assertions: 0,
        failedAssertions: 0,
        notRunAssertions: 0
      },
      requests: [
        {
          requestId: '1',
          name: 'one',
          method: 'GET',
          outcome: 'passed',
          status: 200,
          elapsedMs: 20,
          assertions: []
        },
        {
          requestId: '2',
          name: 'two',
          method: 'GET',
          outcome: 'passed',
          status: 200,
          elapsedMs: 40,
          assertions: []
        },
        {
          requestId: '3',
          name: 'offline',
          method: 'GET',
          outcome: 'error',
          elapsedMs: 100,
          assertions: [],
          error: 'HTTP request failed'
        }
      ]
    },
    line => lines.push(line),
    () => undefined
  )
  expect(lines).toContain('  Total response time: 60 ms')
  expect(lines).toContain('  Average response time: 30.0 ms')
})

it('keeps library execution quiet unless reporting is requested', async () => {
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
  try {
    const portman = new Portman()
    portman.loadOpenApi({
      openapi: '3.0.3',
      info: { title: 'Quiet', version: '1' },
      servers: [{ url: 'https://example.invalid' }],
      paths: { '/ping': { get: { responses: { '200': { description: 'OK' } } } } }
    })
    portman.convert()
    portman.enrich({})
    log.mockClear()
    await portman.execute({ fetch: (async () => new Response('{}')) as typeof fetch })
    expect(log).not.toHaveBeenCalled()
  } finally {
    log.mockRestore()
  }
})

it.each([
  [200, '\x1b[30;42m HTTP 200 \x1b[0m'],
  [299, '\x1b[30;42m HTTP 299 \x1b[0m'],
  [404, '\x1b[30;43m HTTP 404 \x1b[0m'],
  [499, '\x1b[30;43m HTTP 499 \x1b[0m'],
  [500, '\x1b[97;41m HTTP 500 \x1b[0m'],
  [599, '\x1b[97;41m HTTP 599 \x1b[0m'],
  [302, 'HTTP 302'],
  [undefined, 'Request error']
])('highlights HTTP status %s when color is enabled', (status, expected) => {
  const request = {
    requestId: '1',
    name: 'Request',
    method: 'GET',
    outcome: 'passed' as const,
    status,
    elapsedMs: 1,
    assertions: []
  }
  for (const color of [true, false]) {
    const lines: string[] = []
    nativeCliReporter(line => lines.push(line), color).onRequestComplete?.(request)
    const label = color ? expected : status === undefined ? 'Request error' : 'HTTP ' + status
    expect(lines).toContain('\n[GET] Request | ' + label + ' | 1 ms')
  }
})
