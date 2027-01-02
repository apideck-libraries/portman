import type { NativeRequestResult, NativeRunReport, NativeRunOptions } from './nativeRunner'

type WriteLine = (line: string) => void
type SummaryTable = Record<
  string,
  { Total: number; Passed: number; Failed: number; 'Not run': number }
>
const divider = '='.repeat(60)

function section(title: string, write: WriteLine): void {
  write('\n' + divider)
  write(title)
  write(divider)
}

export function printNativeBanner(write: WriteLine = console.log): void {
  write(String.raw` ____   ___  ____  _____ __  __    _    _   _
|  _ \ / _ \|  _ \|_   _|  \/  |  / \  | \ | |
| |_) | | | | |_) | | | | |\/| | / _ \ |  \| |
|  __/| |_| |  _ <  | | | |  | |/ ___ \| |\  |
|_|    \___/|_| \_\ |_| |_|  |_/_/   \_\_| \_|`)
  section('Test suite results', write)
}

// Highlight HTTP status classes only when color output is enabled.
function responseStatus(status: number | undefined, color: boolean): string {
  if (status === undefined) return 'Request error'
  const label = 'HTTP ' + status
  const background =
    status >= 200 && status < 300
      ? '30;42'
      : status >= 400 && status < 500
        ? '30;43'
        : status >= 500 && status < 600
          ? '97;41'
          : undefined
  return color && background ? '\x1b[' + background + 'm ' + label + ' \x1b[0m' : label
}

/** CLI reporting is opt-in so library execution remains quiet. */
export function nativeCliReporter(
  write: WriteLine = console.log,
  color = Boolean(process.stdout.isTTY && process.env.NO_COLOR === undefined)
): Pick<NativeRunOptions, 'onRequestStart' | 'onRequestComplete'> {
  let previousFolder: string | undefined
  return {
    onRequestComplete: request => {
      const path = request.folderPath || []
      const folder = JSON.stringify(path)
      if (folder !== previousFolder) {
        write('\n=== ' + (path.length ? 'Folder: ' + path.join(' / ') : 'Collection root') + ' ===')
        previousFolder = folder
      }
      write(
        '\n' +
          label(request) +
          ' | ' +
          responseStatus(request.status, color) +
          ' | ' +
          request.elapsedMs +
          ' ms'
      )
      if (request.error) write('  [ERROR] ' + request.error)
      for (const log of request.scriptLogs || []) write('  [SCRIPT] ' + log)
      for (const assertion of request.assertions) {
        const label = assertion.notRun ? '– [NOT RUN]' : assertion.passed ? '✓ [PASS]' : '✗ [FAIL]'
        const marker = color
          ? '\x1b[' +
            (assertion.notRun ? '33' : assertion.passed ? '32' : '31') +
            'm' +
            label +
            '\x1b[0m'
          : label
        write('  ' + marker + ' ' + assertion.name)
        if (!assertion.passed && !assertion.notRun)
          write('    ' + (assertion.error || 'Assertion failed'))
        for (const warning of assertion.warnings || []) write('    Warning: ' + warning)
      }
    }
  }
}

function label(request: NativeRequestResult): string {
  return '[' + request.method + '] ' + request.name
}

export function printNativeSummary(
  report: NativeRunReport,
  write: WriteLine = console.log,
  table: (rows: SummaryTable) => void = console.table
): void {
  const { summary, requests } = report
  const responses = requests.filter(request => request.status !== undefined)
  const elapsed = responses.reduce((total, request) => total + request.elapsedMs, 0)
  section('Portman run: ' + report.collection, write)
  write('')
  table({
    Requests: {
      Total: summary.requests,
      Passed: summary.passed,
      Failed: summary.failed,
      'Not run': 0
    },
    Assertions: {
      Total: summary.assertions,
      Passed: summary.assertions - summary.failedAssertions - summary.notRunAssertions,
      Failed: summary.failedAssertions,
      'Not run': summary.notRunAssertions
    }
  })
  write('')
  write('  Total response time: ' + elapsed + ' ms')
  write(
    '  Average response time: ' +
      (responses.length ? (elapsed / responses.length).toFixed(1) + ' ms' : 'N/A')
  )
  const failures = requests.flatMap(request => [
    ...(request.error ? [label(request) + ' | ' + request.error] : []),
    ...request.assertions
      .filter(assertion => !assertion.passed && !assertion.notRun)
      .map(
        assertion =>
          label(request) + ' | ' + assertion.name + ' | ' + (assertion.error || 'Assertion failed')
      )
  ])
  if (failures.length) {
    write('\nFailures')
    failures.forEach((failure, index) => write('  ' + (index + 1) + '. ' + failure))
  }
  write('')
}
