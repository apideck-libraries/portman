function wrap(code: number, value: unknown): string {
  const text = String(value)
  if (!process.stdout.isTTY || process.env.NO_COLOR !== undefined) return text
  return '\x1b[' + code + 'm' + text + '\x1b[0m'
}

export const red = (value: unknown): string => wrap(31, value)
export const green = (value: unknown): string => wrap(32, value)
export const yellow = (value: unknown): string => wrap(33, value)
export const cyan = (value: unknown): string => wrap(36, value)
