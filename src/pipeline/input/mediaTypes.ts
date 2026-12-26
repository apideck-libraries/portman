import type { CompatibilityIssue } from '../core/model'

// Some older specifications indent Media Type Object fields beside the media type.
// Repair only the unambiguous single-media case and report every repair.
export function repairMediaTypes(input: unknown): CompatibilityIssue[] {
  const document = input as any
  const issues: CompatibilityIssue[] = []
  const fields = new Set(['schema', 'example', 'examples', 'encoding'])
  const repair = (content: any, location: string) => {
    if (!content || typeof content !== 'object') return
    const keys = Object.keys(content)
    const media = keys.filter(key => key.includes('/'))
    const siblings = keys.filter(key => fields.has(key))
    if (
      media.length !== 1 ||
      content[media[0]] !== null ||
      !siblings.length ||
      keys.some(key => key !== media[0] && !fields.has(key))
    )
      return
    const value: Record<string, unknown> = {}
    for (const key of siblings) {
      value[key] = content[key]
      delete content[key]
    }
    content[media[0]] = value
    issues.push({
      severity: 'warning',
      capability: 'openapi-media-type',
      message: 'Repaired misplaced media fields at ' + location + ' (' + media[0] + ')'
    })
  }
  for (const [path, item] of Object.entries(document?.paths || {}) as [string, any][]) {
    for (const method of ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']) {
      const operation = item?.[method]
      if (!operation) continue
      const location = method.toUpperCase() + ' ' + path
      repair(operation.requestBody?.content, location + ' request')
      for (const [code, response] of Object.entries(operation.responses || {}) as [string, any][]) {
        repair(response?.content, location + ' response ' + code)
      }
    }
  }
  return issues
}
