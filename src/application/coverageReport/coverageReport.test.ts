import fs from 'fs-extra'
import os from 'os'
import path from 'path'
import { Item } from 'postman-collection'
import { OasMappedOperation } from '../../oas'
import { Portman } from '../../Portman'
import { PostmanMappedOperation } from '../../postman'
import { formatCoverageReport, getCoverageReport } from './coverageReport'

const oaOperation = (method: string, path: string) =>
  new OasMappedOperation(path, method, {} as any)

const pmOperation = (method: string, path: string, exec: string | string[], listen = 'test') =>
  new PostmanMappedOperation({
    item: new Item({
      name: path,
      request: { method, url: `{{baseUrl}}${path}` },
      event: [{ listen, script: { type: 'text/javascript', exec } }]
    } as any)
  })

const test = `pm.test("[GET]::/a - Status code is 2xx", function () {});`

describe('getCoverageReport', () => {
  it('should list the operations without tests', () => {
    const report = getCoverageReport(
      [oaOperation('get', '/a'), oaOperation('post', '/a'), oaOperation('get', '/a/{id}')],
      [pmOperation('GET', '/a', [test]), pmOperation('GET', '/a/:id', `// Check\n${test}`)]
    )
    expect(report).toEqual({
      operations: 3,
      operationsWithTests: 2,
      coverage: 66.7,
      missing: ['POST /a']
    })
  })

  it('should count an operation once when it has several requests', () => {
    const report = getCoverageReport(
      [oaOperation('get', '/a')],
      [pmOperation('GET', '/a', [test]), pmOperation('GET', '/a', [test])]
    )
    expect(report).toMatchObject({ operations: 1, operationsWithTests: 1, coverage: 100 })
  })

  it('should not count scripts without a test', () => {
    const report = getCoverageReport(
      [oaOperation('get', '/a'), oaOperation('get', '/b'), oaOperation('get', '/c')],
      [
        pmOperation('GET', '/a', ['pm.environment.set("id", 1)']),
        pmOperation('GET', '/b', [`  // ${test}`]),
        pmOperation('GET', '/c', [test], 'prerequest')
      ]
    )
    expect(report.missing).toEqual(['GET /a', 'GET /b', 'GET /c'])
  })

  it('should ignore path item keys that are not operations', () => {
    const report = getCoverageReport(
      [oaOperation('get', '/a'), oaOperation('parameters', '/a'), oaOperation('summary', '/a')],
      [pmOperation('GET', '/a', [test])]
    )
    expect(report).toMatchObject({ operations: 1, coverage: 100, missing: [] })
  })

  it('should not round up to 100% while an operation has no test', () => {
    const paths = Array.from({ length: 3000 }, (_, i) => `/p${i}`)
    const request = pmOperation('GET', '/p', [test])
    const report = getCoverageReport(
      paths.map(path => oaOperation('get', path)),
      paths.slice(1).map(path => ({ ...request, pathRef: `GET::${path}` }) as any)
    )
    expect(report.coverage).toBe(99.9)
  })
})

describe('formatCoverageReport', () => {
  it('should show the totals and the missing operations', () => {
    const report = { operations: 3, operationsWithTests: 2, coverage: 66.7, missing: ['POST /a'] }
    expect(formatCoverageReport(report)).toBe(
      [
        'Contract test coverage',
        '  Operations:            3',
        '  Operations with tests: 2',
        '  Coverage:              66.7%',
        '',
        'Missing coverage:',
        '  POST /a'
      ].join('\n')
    )
  })

  it('should leave out the missing list when all operations have tests', () => {
    const report = { operations: 1, operationsWithTests: 1, coverage: 100, missing: [] }
    expect(formatCoverageReport(report)).toContain('Coverage:              100.0%')
    expect(formatCoverageReport(report)).not.toContain('Missing coverage')
  })

  it('should show n/a when the document has no operations', () => {
    expect(formatCoverageReport(getCoverageReport([], []))).toContain('Coverage:              n/a')
  })
})

describe('Portman --coverageReport', () => {
  const configFile = '__tests__/fixtures/portman.coverage-report.json'

  const run = async (coverageReport?: boolean, globals = {}): Promise<string> => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portman-coverage-'))
    const portmanConfig = path.join(dir, 'portman-config.json')
    fs.writeJsonSync(portmanConfig, { ...fs.readJsonSync(configFile), globals })
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
    try {
      await new Portman({
        oaLocal: '__tests__/fixtures/coverage-report.yml',
        portmanConfigFile: portmanConfig,
        portmanConfigPath: portmanConfig,
        postmanConfigPath: 'postman-config.default.json',
        output: path.join(dir, 'collection.json'),
        includeTests: true,
        coverageReport
      } as any).run()
      return log.mock.calls.map(args => args.join(' ')).join('\n')
    } finally {
      log.mockRestore()
      fs.removeSync(dir)
    }
  }

  // - GET /invoices has a test, but an overwrite changes the request path
  // - GET /orders/{id} only has a variation test
  // - DELETE /orders/{id} has schemaValidation enabled, but a 204 has no schema to validate
  it('should report on the generated tests', async () => {
    const output = await run(true)
    expect(output).toContain('Operations:            5')
    expect(output).toContain('Operations with tests: 3')
    expect(output).toContain('Coverage:              60.0%')
    expect(output).toContain('Missing coverage:\n  POST /orders\n  DELETE /orders/{id}')
  })

  it('should report on the collection after the Portman replacements', async () => {
    const output = await run(true, {
      portmanReplacements: [
        {
          searchFor: 'pm.test("[GET]::/orders -',
          replaceWith: 'pm.test.skip("[GET]::/orders -'
        }
      ]
    })
    expect(output).toContain('Operations with tests: 2')
    expect(output).toContain('Missing coverage:\n  GET /orders\n  POST /orders')
  })

  it('should not show the report by default', async () => {
    expect(await run()).not.toContain('Contract test coverage')
  })
})
