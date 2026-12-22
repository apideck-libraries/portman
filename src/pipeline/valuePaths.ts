import { toPath } from 'lodash'

// Wildcards select every array element, including nested arrays.
export function valuesAtPath(
  value: unknown,
  path: string
): { wildcard: boolean; values: unknown[] } {
  const parts = !path || path === '.' ? [] : toPath(path)
  let values: any[] = [value]
  for (const part of parts) {
    values =
      part === '*'
        ? values.flatMap(v => (Array.isArray(v) ? v : []))
        : values.map(v => (v == null ? undefined : v[part]))
  }
  return { wildcard: parts.includes('*'), values }
}
