export { normalizeJsonSchema } from '../../utils/schema'
import standaloneCode from 'ajv/dist/standalone'
import { statusRangeBounds } from '../../core/statusRanges'
import { createSchemaValidator } from '../../core/schemaValidator'
import fs from 'fs'
import { toPath } from 'lodash'
import {
  ConversionReport,
  ExportOptions,
  PortmanAssertion,
  PortmanCollection,
  PortmanOperation,
  RuntimeScript,
  ValueCheck,
  VariableAssignment
} from '../../core/model'

export class CompatibilityError extends Error {
  constructor(
    public report: ConversionReport,
    hint?: string
  ) {
    super(
      report.issues
        .filter(i => i.severity === 'error')
        .map(i => i.message)
        .join('; ') + (hint ? '\n' + hint : '')
    )
    Object.setPrototypeOf(this, CompatibilityError.prototype)
    this.name = 'CompatibilityError'
  }
}

export function newReport(collection: PortmanCollection): ConversionReport {
  return { issues: [...(collection.metadata.issues || [])], omittedAssertions: [] }
}

export function unsupported(
  report: ConversionReport,
  options: ExportOptions,
  op: PortmanOperation,
  assertion: string,
  message: string
): void {
  const severity = options.compatibility === 'warn' ? 'warning' : 'error'
  report.issues.push({
    severity,
    capability: 'assertion',
    requestId: op.requestId,
    assertion,
    message
  })
  report.omittedAssertions.push({ requestId: op.requestId, name: assertion })
}

export function finish(report: ConversionReport, hint?: string): void {
  if (report.issues.some(i => i.severity === 'error')) throw new CompatibilityError(report, hint)
}

const json = (value: unknown) => JSON.stringify(value) ?? 'undefined'

// Compile schema checks to self contained JavaScript so runtimes do not need an Ajv installation.
function schemaValidator(schema: unknown, unknownFormats: string[] = []): string {
  const { ajv, normalized } = createSchemaValidator(schema, unknownFormats, true)
  let code = standaloneCode(ajv, ajv.compile(normalized))
    .replace(/require\("ajv\/dist\/runtime\/ucs2length"\)\.default/g, '(s => Array.from(s).length)')
    .replace(/require\("ajv\/dist\/runtime\/equal"\)\.default/g, '__equal')
    .replace(/require\("ajv\/dist\/runtime\/equal"\)/g, '__equal')
  let helpers = ''
  if (code.includes('require("ajv-formats/dist/formats")')) {
    const formats = fs.readFileSync(require.resolve('ajv-formats/dist/formats'), 'utf8')
    helpers +=
      'const __formats = (() => { const exports = {}; ' +
      formats +
      '\n; return exports.fullFormats; })();'
    code = code.replace(/require\("ajv-formats\/dist\/formats"\)\.fullFormats/g, '__formats')
  }
  if (code.includes('__equal')) {
    helpers +=
      'const __equal = (a,b) => a === b || (a !== null && b !== null && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b) && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => Object.prototype.hasOwnProperty.call(b,k) && __equal(a[k],b[k])));'
  }
  if (/\brequire\(/.test(code)) throw new Error('Schema requires unsupported runtime helpers')
  return (
    '(() => { const module = { exports: {} }; const exports = module.exports; ' +
    helpers +
    code +
    '; return module.exports; })()'
  )
}

const pathReader =
  'const at = (obj, path) => { const values = path.reduce((vs,k) => k === "*" ? vs.flatMap(v => Array.isArray(v) ? v : []) : vs.map(v => v == null ? undefined : v[k]), [obj]); return path.includes("*") ? values : values[0]; };'
const pathParts = (path?: string) => (path && path !== '.' ? toPath(path) : [])
const checkValue = (check: ValueCheck, runtime: 'postman' | 'bruno'): string[] => {
  const expression = (value: unknown): string => {
    if (Array.isArray(value)) return '[' + value.map(expression).join(', ') + ']'
    if (typeof value !== 'string' || !value.includes('{{')) return json(value)
    const get = (key: string) =>
      runtime === 'postman'
        ? 'pm.collectionVariables.get(' + key + ')'
        : '(bru.getVar(' +
          key +
          ') ?? bru.getCollectionVar(' +
          key +
          ') ?? bru.getEnvVar(' +
          key +
          '))'
    const exact = /^\{\{([^{}]+)\}\}$/.exec(value)
    if (exact) return get(json(exact[1]))
    return json(value) + '.replace(/\\{\\{([^{}]+)\\}\\}/g, (_, key) => ' + get('key') + ')'
  }
  const lines: string[] = []
  if (check.exists !== undefined)
    lines.push('expect(value !== undefined).to.equal(' + check.exists + ');')
  if ('equals' in check)
    lines.push('expect(value).to.deep.equal(' + expression(check.equals) + ');')
  if (check.contains !== undefined)
    lines.push('expect(value).to.include(' + expression(check.contains) + ');')
  if (check.oneOf) lines.push('expect(value).to.be.oneOf(' + expression(check.oneOf) + ');')
  if (check.length !== undefined)
    lines.push('expect(value).to.have.length(Number(' + expression(check.length) + '));')
  if (check.minLength !== undefined)
    lines.push('expect(value.length).to.be.at.least(Number(' + expression(check.minLength) + '));')
  if (check.maxLength !== undefined)
    lines.push('expect(value.length).to.be.at.most(Number(' + expression(check.maxLength) + '));')
  if (check.custom) {
    const chain = check.custom.replace(/\.{2,}/g, '.').replace(/^\.|\.$/g, '')
    lines.push('expect(value).' + chain + ';')
  }
  return lines
}

export function renderAssertion(a: PortmanAssertion, runtime: 'postman' | 'bruno'): string {
  const pm = runtime === 'postman'
  const status = pm ? 'pm.response.code' : 'res.getStatus()'
  const body = pm ? 'pm.response.json()' : 'res.getBody()'
  const header = (name: string) =>
    pm ? 'pm.response.headers.get(' + json(name) + ')' : 'res.getHeader(' + json(name) + ')'
  const bodySelection = (path: string, match?: unknown) => {
    const selection = 'at(' + body + ', ' + json(pathParts(path)) + ')'
    return match === undefined
      ? selection
      : selection + '.filter(v => JSON.stringify(v) === JSON.stringify(' + json(match) + '))'
  }
  const lines: string[] = []
  switch (a.type) {
    case 'status': {
      const bounds = typeof a.code === 'string' ? statusRangeBounds(a.code) : undefined
      lines.push(
        bounds
          ? 'expect(' + status + ').to.be.within(' + bounds[0] + ', ' + bounds[1] + ');'
          : 'expect(' + status + ').to.equal(' + a.code + ');'
      )
      break
    }
    case 'time':
      lines.push(
        'expect(' +
          (pm ? 'pm.response.responseTime' : 'res.getResponseTime()') +
          ').to.be.below(' +
          a.maxMs +
          ');'
      )
      break
    case 'header':
      lines.push('const value = ' + header(a.header) + ';', ...checkValue(a.check, runtime))
      break
    case 'body': {
      const parts = pathParts(a.path)
      lines.push(pathReader)
      if (parts.includes('*')) {
        lines.push('const values = ' + bodySelection(a.path, a.match) + ';')
        if (a.check.exists === false) {
          lines.push('expect(values.every(v => v === undefined)).to.equal(true);')
        } else {
          lines.push(
            'expect(values.length).to.be.above(0);',
            'expect(values.some(value => { try { ' +
              checkValue(a.check, runtime).join(' ') +
              ' return true; } catch (_) { return false; } })).to.equal(true);'
          )
        }
      } else {
        lines.push(
          'const value = at(' + body + ', ' + json(parts) + ');',
          ...checkValue(a.check, runtime)
        )
      }
      break
    }
    case 'json':
      if (pm) lines.push('const value = ' + body + ';', 'expect(value).not.to.equal(undefined);')
      else
        // Bruno's QuickJS runtime may expose only the parsed body. Use the
        // content type and byte length to distinguish JSON scalar strings.
        lines.push(
          [
            'const validJson = (() => { try {',
            'const raw = res.getDataBuffer?.();',
            'if (raw != null) { JSON.parse(raw.toString("utf8")); return true; }',
            'const value = res.getBody();',
            'if (value !== null && typeof value === "object") return true;',
            'if (typeof value !== "string" && value !== null) return value !== undefined;',
            'const jsonType = /(?:\\/|\\+)json(?:\\s*;|$)/i.test(res.getHeader("content-type") || "");',
            'const size = res.getSize?.()?.body || 0;',
            'const textBytes = value === null ? 0 : (encodeURIComponent(value).match(/%[0-9A-F]{2}|./g) || []).length;',
            'if (jsonType && size > textBytes) return true;',
            'if (typeof value === "string") { JSON.parse(value); return true; }',
            'return false; } catch (_) { return false; } })();'
          ].join(' '),
          'expect(validJson).to.equal(true);'
        )
      break
    case 'empty':
      lines.push(
        'expect(' + (pm ? 'pm.response.text()' : 'res.getBody()') + ' || "").to.equal("");'
      )
      break
    case 'json-schema':
      lines.push(
        'const validate = ' + schemaValidator(a.schema, a.unknownFormats) + ';',
        'const valid = validate(' + body + ');',
        'expect(valid, JSON.stringify(validate.errors)).to.equal(true);'
      )
      break
  }
  const code = lines.join('\n')
  const script =
    '// ' +
    a.name.replace(/[\r\n]/g, ' ') +
    '\n' +
    (pm ? 'pm.test' : 'test') +
    '(' +
    json(a.name) +
    ', function () {\n' +
    (pm ? code.replace(/\bexpect\(/g, 'pm.expect(') : code) +
    '\n});'
  if ((a.type === 'body' || a.type === 'header') && a.whenPresent) {
    const read =
      a.type === 'header'
        ? 'return ' + header(a.header) + ';'
        : pathReader +
          ' const value = ' +
          bodySelection(a.path, a.match) +
          '; return Array.isArray(value) && ' +
          json(pathParts(a.path).includes('*')) +
          ' && !value.some(v => v !== undefined) ? undefined : value;'
    return (
      'if ((() => { try { ' +
      read +
      ' } catch (_) { return undefined; } })() !== undefined) {\n' +
      script +
      '\n}'
    )
  }
  return script
}

export function renderAssignment(
  a: VariableAssignment,
  runtime: 'postman' | 'bruno',
  log = true
): string {
  const pm = runtime === 'postman'
  let value: string
  switch (a.source) {
    case 'value':
      if (a.value === undefined) throw new Error('Variable assignment has no value: ' + a.name)
      value = json(a.value)
      break
    case 'response.header':
      value = pm
        ? 'pm.response.headers.get(' + json(a.path) + ')'
        : 'res.getHeader(' + json(a.path) + ')'
      break
    case 'response.body':
      value =
        'at((() => { try { return ' +
        (pm
          ? 'pm.response.json()'
          : '(() => { const body = res.getBody(); return typeof body === "string" ? JSON.parse(body) : body; })()') +
        '; } catch (_) { return {}; } })(), ' +
        json(pathParts(a.path)) +
        ')'
      break
    case 'request.body':
      value =
        'at(' +
        (pm ? 'JSON.parse(pm.request.body.raw || "{}")' : 'req.getBody()') +
        ', ' +
        json(pathParts(a.path)) +
        ')'
      break
  }
  const success = log
    ? 'console.log(' +
      json('- use {{' + a.name + '}} as collection variable for value') +
      ', value);'
    : ''
  const missing = log
    ? 'console.log(' +
      json('INFO - Unable to assign variable {{' + a.name + '}}, value is undefined.') +
      ');'
    : ''
  return (
    '{ ' +
    pathReader +
    ' const value = (() => { try { return ' +
    value +
    '; } catch (_) { return undefined; } })(); if (value !== undefined) { ' +
    (pm ? 'pm.collectionVariables.set' : 'bru.setVar') +
    '(' +
    json(a.name) +
    ', value); ' +
    success +
    ' } else { ' +
    missing +
    ' } }'
  )
}

export function renderScripts(
  op: PortmanOperation,
  runtime: 'postman' | 'bruno',
  options: ExportOptions,
  report: ConversionReport
): RuntimeScript[] {
  const scripts: RuntimeScript[] = []
  const tests: string[] = []
  for (const assertion of op.assertions) {
    try {
      if (assertion.type === 'json-schema') {
        const { ignoredFormats, fallbackPatterns, unsupportedPatterns } = createSchemaValidator(
          assertion.schema,
          assertion.unknownFormats
        )
        if (ignoredFormats.length)
          report.issues.push({
            severity: 'warning',
            capability: 'schema-format',
            requestId: op.requestId,
            assertion: assertion.name,
            message:
              'Unknown schema formats are not validated: ' +
              ignoredFormats.join(', ') +
              '. Use --extraUnknownFormats to acknowledge custom formats.'
          })
        if (fallbackPatterns.length)
          report.issues.push({
            severity: 'warning',
            capability: 'schema-pattern-fallback',
            requestId: op.requestId,
            assertion: assertion.name,
            message:
              'Using standard regular expression mode for patterns: ' +
              JSON.stringify(fallbackPatterns)
          })
        if (unsupportedPatterns.length)
          report.issues.push({
            severity: options.compatibility === 'warn' ? 'warning' : 'error',
            capability: 'schema-pattern-unsupported',
            requestId: op.requestId,
            assertion: assertion.name,
            message:
              'Cannot compile schema patterns. These constraints are omitted: ' +
              JSON.stringify(unsupportedPatterns)
          })
      }
      tests.push(renderAssertion(assertion, runtime))
    } catch (error) {
      unsupported(
        report,
        options,
        op,
        assertion.name,
        'Cannot render ' + assertion.name + ': ' + (error as Error).message
      )
    }
  }
  if (op.skippedSchemaValidation) {
    tests.push(
      '// Response Validation - Disabled due to Circular Reference\n' +
        'console.log(' +
        json(op.skippedSchemaValidation) +
        ');'
    )
    report.issues.push({
      severity: 'warning',
      capability: 'schema-validation',
      requestId: op.requestId,
      message:
        'Schema validation skipped due to a circular reference: ' + op.skippedSchemaValidation
    })
  }
  for (const assignment of op.variableAssignments) {
    try {
      tests.push(renderAssignment(assignment, runtime, options.logAssignVariables !== false))
    } catch (error) {
      report.issues.push({
        severity: 'error',
        capability: 'variable-assignment',
        requestId: op.requestId,
        message: (error as Error).message
      })
    }
  }
  if (tests.length) scripts.push({ runtime, phase: 'tests', code: tests.join('\n') })
  for (const script of op.scripts) {
    if (script.runtime !== runtime) {
      report.issues.push({
        severity: 'warning',
        capability: 'custom-script',
        requestId: op.requestId,
        message: 'Custom ' + script.runtime + ' script cannot run in ' + runtime
      })
      continue
    }
    if (script.overwrite) {
      if (script.phase === 'tests' && tests.length) {
        report.issues.push({
          severity: 'warning',
          capability: 'custom-script',
          requestId: op.requestId,
          message: 'Explicit test overwrite replaces generated tests and variable assignments'
        })
        report.omittedAssertions.push(
          ...op.assertions.map(a => ({ requestId: op.requestId, name: a.name }))
        )
      }
      for (let i = scripts.length - 1; i >= 0; i--)
        if (scripts[i].phase === script.phase) scripts.splice(i, 1)
    }
    if (script.prepend) scripts.unshift(script)
    else scripts.push(script)
  }
  return scripts
}
