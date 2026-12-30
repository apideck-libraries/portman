export function startProgress(message: string): {
  succeed: (message: string) => void
  fail: (message: string) => void
} {
  console.log(message)
  return {
    succeed: result => console.log('✓ ' + result),
    fail: result => console.error('✗ ' + result)
  }
}
