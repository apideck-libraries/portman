import type { NativeRequestResult, NativeRunReport, NativeRunOptions } from './nativeRunner'

type WriteLine = (line: string) => void

/** CLI reporting is opt-in so library execution remains quiet. */
export function nativeCliReporter(
  write: WriteLine = console.log,
  color = Boolean(process.stdout.isTTY && process.env.NO_COLOR === undefined)
): Pick<NativeRunOptions, 'onRequestStart' | 'onRequestComplete'> {
  return {
    onRequestStart: request => write('\n[' + request.method + '] ' + request.name),
    onRequestComplete: request => {
      write(
        '  ' +
          (request.status === undefined ? 'Request error' : 'HTTP ' + request.status) +
          ' | ' +
          request.elapsedMs +
          ' ms'
      )
      if (request.error) write('  [ERROR] ' + request.error)
      for (const assertion of request.assertions) {
        const label = assertion.passed ? '✓ [PASS]' : '✗ [FAIL]'
        const marker = color
          ? '\x1b[' + (assertion.passed ? '32' : '31') + 'm' + label + '\x1b[0m'
          : label
        write('  ' + marker + ' ' + assertion.name)
        if (!assertion.passed) write('    ' + (assertion.error || 'Assertion failed'))
      }
    }
  }
}

function label(request: NativeRequestResult): string {
  return '[' + request.method + '] ' + request.name
}

export function printNativeSummary(report: NativeRunReport, write: WriteLine = console.log): void {
  const { summary, requests } = report
  const responses = requests.filter(request => request.status !== undefined)
  const elapsed = responses.reduce((total, request) => total + request.elapsedMs, 0)
  const rows = [
    ['Requests', summary.requests, summary.passed, summary.failed],
    [
      'Assertions',
      summary.assertions,
      summary.assertions - summary.failedAssertions,
      summary.failedAssertions
    ]
  ]
  write('\nPortman native run: ' + report.collection)
  write('  ' + ' '.repeat(12) + 'Total'.padStart(7) + 'Passed'.padStart(8) + 'Failed'.padStart(8))
  for (const [name, total, passed, failed] of rows) {
    write(
      '  ' +
        String(name).padEnd(12) +
        String(total).padStart(7) +
        String(passed).padStart(8) +
        String(failed).padStart(8)
    )
  }
  write('  Total response time: ' + elapsed + ' ms')
  write(
    '  Average response time: ' +
      (responses.length ? (elapsed / responses.length).toFixed(1) + ' ms' : 'N/A')
  )
  const failures = requests.flatMap(request => [
    ...(request.error ? [label(request) + ' | ' + request.error] : []),
    ...request.assertions
      .filter(assertion => !assertion.passed)
      .map(
        assertion =>
          label(request) + ' | ' + assertion.name + ' | ' + (assertion.error || 'Assertion failed')
      )
  ])
  if (failures.length) {
    write('\nFailures')
    failures.forEach((failure, index) => write('  ' + (index + 1) + '. ' + failure))
  }
}
