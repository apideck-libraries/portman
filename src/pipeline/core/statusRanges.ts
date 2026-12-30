export type StatusRange = '1xx' | '2xx' | '3xx' | '4xx' | '5xx'

// OpenAPI permits exactly these five wildcard response keys.
export function statusRange(value: string): StatusRange | undefined {
  return /^[1-5]xx$/i.test(value) ? (value.toLowerCase() as StatusRange) : undefined
}

export function statusRangeBounds(range: StatusRange): [number, number] {
  const minimum = Number(range[0]) * 100
  return [minimum, minimum + 99]
}
