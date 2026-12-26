import * as terminalColor from './terminalColors'

export class PortmanError extends Error {
  public static render(error: Record<string, unknown>): void {
    const consoleLine = process.stdout.columns ? '='.repeat(process.stdout.columns) : '='.repeat(80)

    console.log(
      '😰',
      terminalColor.yellow(`Portman Error:
    `)
    )
    error?.error && console.log(terminalColor.red(error.error))
    error?.detail && console.log(terminalColor.red(error.detail))
    console.log(terminalColor.red(consoleLine))

    process.exit(1)
  }
}
