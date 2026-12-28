import { Item } from 'postman-collection'
import { OasMappedOperation } from '../../oas'
import { PostmanMappedOperation } from '../../postman'
import { METHODS } from '../../utils'

export interface CoverageReport {
  operations: number
  operationsWithTests: number
  /** Percentage with one decimal, null when the OpenAPI document has no operations */
  coverage: number | null
  /** Operations without a test, e.g. "GET /orders" */
  missing: string[]
}

const hasTests = (item: Item): boolean =>
  item.events
    .filter(event => event.listen === 'test', null)
    .some(event => {
      const exec = event.script?.exec as string | string[] | undefined
      const script = Array.isArray(exec) ? exec.join('\n') : exec || ''
      return script.split('\n').some(line => /^(?!\s*\/\/).*\bpm\.test\(/.test(line))
    })

/** Percentage with one decimal. Never rounds up to 100 while an operation has no test. */
const percentage = (covered: number, total: number): number | null => {
  if (total === 0) return null
  const rounded = Math.round((covered / total) * 1000) / 10
  return covered < total ? Math.min(rounded, 99.9) : rounded
}

/**
 * Reports which operations of the OpenAPI document have at least one generated test (`pm.test`).
 * It reads the generated requests, not the Portman config, so a test that is enabled in the config
 * but not generated does not count.
 *
 * `pathRefByItemId` holds the operation of the requests before the overwrites, since an overwrite
 * can change the path of a request.
 */
export const getCoverageReport = (
  oaOperations: OasMappedOperation[],
  pmOperations: PostmanMappedOperation[],
  pathRefByItemId: Record<string, string> = {}
): CoverageReport => {
  const tested = new Set(
    pmOperations
      .filter(({ item }) => hasTests(item))
      .map(({ item, pathRef }) => pathRefByItemId[item.id] || pathRef)
  )
  // A path item can also hold keys that are not operations, such as "parameters" and "summary"
  const operations = oaOperations.filter(({ method }) => METHODS.includes(method))
  const missing = operations.filter(({ pathRef }) => !tested.has(pathRef))
  const operationsWithTests = operations.length - missing.length

  return {
    operations: operations.length,
    operationsWithTests,
    coverage: percentage(operationsWithTests, operations.length),
    missing: missing.map(({ method, path }) => `${method} ${path}`)
  }
}

export const formatCoverageReport = (report: CoverageReport): string => {
  const { operations, operationsWithTests, coverage, missing } = report
  const lines = [
    'Contract test coverage',
    `  Operations:            ${operations}`,
    `  Operations with tests: ${operationsWithTests}`,
    `  Coverage:              ${coverage === null ? 'n/a' : `${coverage.toFixed(1)}%`}`
  ]
  if (missing.length > 0) {
    lines.push('', 'Missing coverage:', ...missing.map(operation => `  ${operation}`))
  }
  return lines.join('\n')
}
