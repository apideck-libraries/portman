import { parseJsonTemplate } from '../../utils/jsonTemplates'
import { camelCase, kebabCase } from 'lodash'

export const supportedDynamicVariables = new Set([
  '$randomInt',
  '$randomBoolean',
  '$randomUUID',
  '$guid',
  '$timestamp',
  '$isoTimestamp'
])

const quote = (value: unknown): string => JSON.stringify(value) ?? 'undefined'
const tick = String.fromCharCode(96)
const property = (key: string) => (/^[A-Za-z_$][\w$]*$/.test(key) ? key : quote(key))
const envAccess = (key: string) =>
  /^[A-Za-z_$][\w$]*$/.test(key) ? 'env.' + key : 'env[' + quote(key) + ']'
const canonical = (value: any): string => {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.keys(value)
        .sort()
        .map(key => quote(key) + ':' + canonical(value[key]))
        .join(',') +
      '}'
    )
  return quote(value)
}
const access = (base: string, parts: string[]) =>
  base +
  parts
    .map(part =>
      /^[A-Za-z_$][\w$]*$/.test(part)
        ? '?.' + part
        : /^\d+$/.test(part)
          ? '?.[' + part + ']'
          : '?.[' + quote(part) + ']'
    )
    .join('')

const reserved = new Set([
  'env',
  'response',
  'body',
  'url',
  'headers',
  'requestBody',
  'elapsedMs',
  'readJson',
  'valuesAt',
  'started',
  'payload',
  'form',
  'value',
  'values',
  'Response',
  'AbortSignal',
  'URL',
  'URLSearchParams',
  'Buffer',
  'String',
  'Number',
  'Object',
  'Math',
  'Error',
  'encodeURIComponent',
  'undefined',
  'createEnv',
  'stringifyValue',
  'arguments',
  'eval',
  'implements',
  'interface',
  'private',
  'protected',
  'public',
  'static',
  'package',
  'JSON',
  'performance',
  'skip',
  'matches',
  'compileSchema',
  'expect',
  'test',
  'describe',
  'beforeAll',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'function',
  'if',
  'import',
  'in',
  'instanceof',
  'let',
  'new',
  'null',
  'return',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'typeof',
  'var',
  'void',
  'while',
  'with',
  'yield'
])

export interface VitestRequest {
  name: string
  schemaName: string
  folderPath: string[]
  method: string
  url: string
  pathValues: [string, string][]
  query: any[]
  headers: any[]
  auth?: any
  body?: any
  variables: Record<string, string>
  timeout: number
  followRedirects: boolean
  maxRedirects: number
  assertions: any[]
  assignments: any[]
}

export function generateVitestFiles(
  name: string,
  defaults: Record<string, string>,
  environments: { name: string; variables: Record<string, string> }[],
  requests: VitestRequest[]
): Record<string, string> {
  const assigned = new Map<string, string>()
  const assignmentCounts = new Map<string, number>()
  const used = new Set(reserved)
  for (const request of requests)
    for (const entry of request.assignments) {
      assignmentCounts.set(entry.name, (assignmentCounts.get(entry.name) || 0) + 1)
      if (assigned.has(entry.name)) continue
      let base = /^[A-Za-z_$][\w$]*$/.test(entry.name)
        ? entry.name
        : camelCase(entry.name) || 'assignedValue'
      if (!/^[A-Za-z_$]/.test(base)) base = 'assigned' + base
      if (used.has(base) || base.startsWith('__portmanAssignment') || /^validate[A-Z]/.test(base))
        base = 'assigned_' + base
      let identifier = base
      let suffix = 1
      while (used.has(identifier)) identifier = base + '_' + suffix++
      used.add(identifier)
      assigned.set(entry.name, identifier)
    }

  let needsResponse = false
  let needsSchema = false
  let needsStringify = false
  let usesEnvironment = false
  const schemas = new Map<string, string>()
  const schemaPaths = new Set<string>()
  const schemaImports: string[] = []
  const schemaFiles: Record<string, string> = {}
  const lines: string[] = []
  const emit = (indent: number, line: string) => lines.push(line ? '  '.repeat(indent) + line : '')

  emit(0, "import { beforeAll, describe, expect, test } from 'vitest'")
  emit(0, "import { env } from './utils/env'")

  emit(0, '')
  emit(0, 'describe(' + quote(name) + ', { concurrent: false, shuffle: false }, () => {')
  for (const identifier of assigned.values()) emit(1, 'let ' + identifier + ': any')
  const environmentPosition = lines.length
  if (assigned.size) emit(1, '')

  for (const request of requests) {
    const local = request.variables || {}
    const markers = new Map(request.pathValues)
    const referencedAssignments = new Map<string, string>()
    const variable = (key: string, seen = new Set<string>()): string => {
      if (assigned.has(key)) {
        usesEnvironment = true
        referencedAssignments.set(key, assigned.get(key)!)
        return assigned.get(key)!
      }
      if (Object.prototype.hasOwnProperty.call(local, key) && !seen.has(key)) {
        const next = new Set(seen)
        next.add(key)
        return stringCode(local[key], next)
      }
      usesEnvironment = true
      return envAccess(key)
    }
    const stringVariable = (key: string, seen = new Set<string>()): string => {
      const expression = variable(key, seen)
      if (!assigned.has(key)) return expression
      needsStringify = true
      return 'stringifyValue(' + expression + ')'
    }
    const stringCode = (value: unknown, seen = new Set<string>()): string => {
      const text = String(value ?? '')
      const exact = /^\{\{([^{}]+)\}\}$/.exec(text)
      if (exact) {
        const expr = stringVariable(exact[1], seen)
        return expr
      }
      const pattern = /\{\{([^{}]+)\}\}|__PORTMAN_PATH_\d+_\d+__/g
      let cursor = 0
      let result = ''
      let match: RegExpExecArray | null
      const escape = (s: string) =>
        s
          .replace(/\\/g, '\\\\')
          .replace(/\r/g, '\\r')
          .replace(/\n/g, '\\n')
          .split(tick)
          .join('\\' + tick)
          .replace(/\$/g, '\\$')
      while ((match = pattern.exec(text))) {
        result += escape(text.slice(cursor, match.index))
        const expression = match[1]
          ? stringVariable(match[1], seen)
          : markers.has(match[0])
            ? 'encodeURIComponent(String(' + stringCode(markers.get(match[0]), seen) + '))'
            : quote(match[0])
        result += '$' + '{' + expression + '}'
        cursor = pattern.lastIndex
      }
      if (!cursor) return quote(text)
      return tick + result + escape(text.slice(cursor)) + tick
    }
    const valueCode = (value: any, depth = 0): string => {
      if (typeof value === 'string') {
        const raw = /^\{\{\{([^{}]+)\}\}\}$/.exec(value)
        if (raw) {
          const expr = variable(raw[1])
          return assigned.has(raw[1])
            ? '(typeof ' + expr + ' === "string" ? JSON.parse(' + expr + ') : ' + expr + ')'
            : 'JSON.parse(' + expr + ')'
        }
        return stringCode(value)
      }
      if (Array.isArray(value)) {
        if (value.some(v => v !== null && typeof v === 'object')) {
          const pad = '  '.repeat(depth + 1)
          return (
            '[\n' +
            value.map(v => pad + valueCode(v, depth + 1)).join(',\n') +
            '\n' +
            '  '.repeat(depth) +
            ']'
          )
        }
        return '[' + value.map(v => valueCode(v, depth + 1)).join(', ') + ']'
      }
      if (value && typeof value === 'object') {
        const entries = Object.entries(value)
        if (!entries.length) return '{}'
        const pad = '  '.repeat(depth + 1)
        return (
          '{\n' +
          entries.map(([k, v]) => pad + property(k) + ': ' + valueCode(v, depth + 1)).join(',\n') +
          '\n' +
          '  '.repeat(depth) +
          '}'
        )
      }
      return quote(value)
    }
    const expected = (value: any, actual: string): string => {
      if (Array.isArray(value)) return '[' + value.map(v => expected(v, actual)).join(', ') + ']'
      if (typeof value !== 'string') return valueCode(value)
      const exact = /^\{\{([^{}]+)\}\}$/.exec(value)
      if (!exact) return stringCode(value)
      const expr = variable(exact[1])
      return (
        '(typeof ' +
        actual +
        " === 'number' && String(" +
        expr +
        ").trim() !== '' && Number.isFinite(Number(" +
        expr +
        ')) ? Number(' +
        expr +
        ') : ' +
        expr +
        ')'
      )
    }
    const check = (value: string, c: any): string[] => {
      const result: string[] = []
      if (c.exists !== undefined)
        result.push('expect(' + value + ').' + (c.exists ? 'toBeDefined()' : 'toBeUndefined()'))
      if (Object.prototype.hasOwnProperty.call(c, 'equals'))
        result.push('expect(' + value + ').toEqual(' + expected(c.equals, value) + ')')
      if (c.contains !== undefined)
        result.push('expect(' + value + ').toContain(' + expected(c.contains, value) + ')')
      if (c.oneOf)
        result.push('expect(' + expected(c.oneOf, value) + ').toContainEqual(' + value + ')')
      if (c.length !== undefined)
        result.push(
          'expect(' +
            value +
            '?.length).toBe(' +
            (typeof c.length === 'number'
              ? c.length
              : 'Number(' + expected(c.length, value) + ')') +
            ')'
        )
      if (c.minLength !== undefined)
        result.push(
          'expect(' +
            value +
            '?.length).toBeGreaterThanOrEqual(' +
            (typeof c.minLength === 'number'
              ? c.minLength
              : 'Number(' + expected(c.minLength, value) + ')') +
            ')'
        )
      if (c.maxLength !== undefined)
        result.push(
          'expect(' +
            value +
            '?.length).toBeLessThanOrEqual(' +
            (typeof c.maxLength === 'number'
              ? c.maxLength
              : 'Number(' + expected(c.maxLength, value) + ')') +
            ')'
        )
      return result
    }

    emit(
      1,
      'describe(' +
        quote([...request.folderPath, request.method + ' ' + request.name].join(' / ')) +
        ', () => {'
    )
    emit(2, 'let response: Response')
    const needsBody =
      request.assertions.some(a => ['body', 'json', 'json-schema'].includes(a.type)) ||
      request.assignments.some(a => a.source === 'response.body')
    const needsText = request.assertions.some(a => a.type === 'empty')
    const needsRequestBody = request.assignments.some(a => a.source === 'request.body')
    const needsTime = request.assertions.some(a => a.type === 'time')
    if (needsBody) {
      needsResponse = true
      emit(2, 'let body: any')
    }
    if (needsText) emit(2, 'let text: string')
    if (needsRequestBody) emit(2, 'let requestBody: any')
    if (needsTime) emit(2, 'let elapsedMs: number')
    const assignmentResults = new Map<any, string>()
    const localNames = new Set(used)
    for (const assignment of request.assignments) {
      const hasDefault =
        Object.prototype.hasOwnProperty.call(defaults, assignment.name) ||
        environments.some(e => Object.prototype.hasOwnProperty.call(e.variables, assignment.name))
      if (!hasDefault && assignmentCounts.get(assignment.name) === 1) continue
      const base = assigned.get(assignment.name)! + 'Result'
      let result = base
      let suffix = 2
      while (localNames.has(result)) result = base + suffix++
      localNames.add(result)
      assignmentResults.set(assignment, result)
      emit(2, 'let ' + result + ': any')
    }
    const schemaNames = new Map<any, string>()
    for (const assertion of request.assertions.filter(a => a.type === 'json-schema')) {
      needsSchema = true
      const signature = canonical(assertion.schema)
      let schemaId = schemas.get(signature)
      if (!schemaId) {
        const slug = kebabCase(request.schemaName || request.name).slice(0, 60) || 'request'
        let schemaPath = 'schemas/' + slug
        let suffix = 2
        while (schemaPaths.has(schemaPath)) schemaPath = 'schemas/' + slug + '-' + suffix++
        schemaPaths.add(schemaPath)
        const operationName = camelCase(schemaPath.slice('schemas/'.length)) || 'request'
        const base =
          (/^[A-Za-z_$]/.test(operationName) ? operationName : 'operation' + operationName) +
          'Schema'
        schemaId = base
        suffix = 2
        while (used.has(schemaId)) schemaId = base + suffix++
        used.add(schemaId)
        localNames.add(schemaId)
        schemas.set(signature, schemaId)
        schemaImports.push('import { schema as ' + schemaId + " } from './" + schemaPath + "'")
        schemaFiles[schemaPath + '.ts'] =
          'export const schema = ' + JSON.stringify(assertion.schema, null, 2) + ' as const\n'
      }
      const base =
        'validate' + schemaId[0].toUpperCase() + schemaId.slice(1).replace(/Schema\d*$/, '')
      let schemaName = base
      let suffix = 2
      while (localNames.has(schemaName)) schemaName = base + suffix++
      localNames.add(schemaName)
      schemaNames.set(assertion, schemaName)
      emit(
        2,
        'const ' +
          schemaName +
          ' = compileSchema(' +
          schemaId +
          ', ' +
          Boolean(assertion.modern) +
          ', ' +
          quote(assertion.formats || []) +
          ')'
      )
    }
    emit(2, '')
    emit(2, 'beforeAll(async () => {')
    const hookStart = lines.length
    emit(3, 'const url = new URL(' + stringCode(request.url) + ')')
    const queryNames = new Set<string>()
    const existingQuery = request.url.split('?')[1]?.split('#')[0] || ''
    for (const param of request.query) {
      const key = stringCode(param.name)
      if (!queryNames.has(param.name)) {
        if (existingQuery.split('&').some(part => part.split('=')[0] === param.name))
          emit(3, 'url.searchParams.delete(' + key + ')')
        queryNames.add(param.name)
      }
      if (!param.disabled)
        emit(3, 'url.searchParams.append(' + key + ', ' + stringCode(param.value) + ')')
    }
    const headers = new Map<string, [string, string]>()
    for (const h of request.headers) {
      if (h.disabled) headers.delete(h.name.toLowerCase())
      else
        headers.set(h.name.toLowerCase(), [
          h.name.includes('{{') ? '[' + stringCode(h.name) + ']' : property(h.name),
          stringCode(h.value)
        ])
    }
    const auth = request.auth
    if (auth?.type === 'bearer')
      headers.set('authorization', ['Authorization', stringCode('Bearer ' + (auth.token || ''))])
    if (auth?.type === 'basic')
      headers.set('authorization', [
        'Authorization',
        "'Basic ' + Buffer.from(" +
          stringCode(auth.username) +
          " + ':' + " +
          stringCode(auth.password) +
          ").toString('base64')"
      ])
    if (auth?.type === 'apikey') {
      if (auth.placement === 'query')
        emit(
          3,
          'url.searchParams.set(' + stringCode(auth.key) + ', ' + stringCode(auth.value) + ')'
        )
      else
        headers.set(String(auth.key).toLowerCase(), [
          String(auth.key).includes('{{') ? '[' + stringCode(auth.key) + ']' : property(auth.key),
          stringCode(auth.value)
        ])
    }
    let bodyExpression: string | undefined
    if (request.body?.type === 'form-urlencoded') {
      emit(3, 'const form = new URLSearchParams()')
      for (const field of request.body.data.filter((v: any) => !v.disabled))
        emit(3, 'form.append(' + stringCode(field.name) + ', ' + stringCode(field.value) + ')')
      bodyExpression = 'form.toString()'
      if (needsRequestBody) emit(3, 'requestBody = Object.fromEntries(form)')
    } else if (request.body?.type === 'json') {
      try {
        const parsed = parseJsonTemplate(request.body.data)
        emit(3, (needsRequestBody ? 'requestBody = ' : 'const payload = ') + valueCode(parsed, 3))
        bodyExpression = 'JSON.stringify(' + (needsRequestBody ? 'requestBody' : 'payload') + ')'
      } catch {
        bodyExpression = stringCode(request.body.data)
        if (needsRequestBody) emit(3, 'requestBody = JSON.parse(' + bodyExpression + ')')
      }
    } else if (request.body) {
      bodyExpression = stringCode(request.body.data)
      if (needsRequestBody) emit(3, 'requestBody = ' + bodyExpression)
    } else if (needsRequestBody) emit(3, 'requestBody = undefined')
    if (request.body && !headers.has('content-type'))
      headers.set('content-type', [property('Content-Type'), quote(request.body.contentType)])
    if (needsTime) emit(3, 'const started = performance.now()')
    emit(3, 'response = await fetch(url, {')
    emit(4, 'method: ' + quote(request.method) + ',')
    if (headers.size) {
      emit(4, 'headers: {')
      for (const [key, value] of headers.values()) emit(5, key + ': ' + value + ',')
      emit(4, '},')
    }
    if (bodyExpression) emit(4, 'body: ' + bodyExpression + ',')
    emit(4, 'redirect: ' + quote(request.followRedirects ? 'follow' : 'manual') + ',')
    emit(4, 'signal: AbortSignal.timeout(' + request.timeout + '),')
    emit(3, '})')
    if (needsBody) emit(3, 'body = await readJson(response)')
    if (needsText) emit(3, 'text = await response.clone().text()')
    if (needsTime) emit(3, 'elapsedMs = performance.now() - started')
    for (const assignment of request.assignments) {
      const target = assigned.get(assignment.name)!
      const value =
        assignment.source === 'value'
          ? valueCode(assignment.value, 3)
          : assignment.source === 'response.header'
            ? 'response.headers.get(' + quote(assignment.path) + ') ?? undefined'
            : access(
                assignment.source === 'response.body' ? 'body' : 'requestBody',
                assignment.parts
              )
      const result = assignmentResults.get(assignment)
      if (result) emit(3, result + ' = ' + value)
      emit(3, target + ' = ' + (result || value))
    }
    emit(2, '}, ' + (request.timeout + 5000) + ')')

    for (const a of request.assertions) {
      emit(2, '')
      emit(2, 'test(' + quote(a.name) + ', ' + (a.whenPresent ? '({ skip })' : '()') + ' => {')
      if (a.type === 'status') {
        if (a.code === '2xx') emit(3, 'expect(response.ok).toBe(true)')
        else if (typeof a.code === 'string') {
          const min = Number(a.code[0]) * 100
          emit(3, 'expect(response.status).toBeGreaterThanOrEqual(' + min + ')')
          emit(3, 'expect(response.status).toBeLessThan(' + (min + 100) + ')')
        } else emit(3, 'expect(response.status).toBe(' + a.code + ')')
      } else if (a.type === 'time') emit(3, 'expect(elapsedMs).toBeLessThan(' + a.maxMs + ')')
      else if (a.type === 'json') emit(3, 'expect(body).toBeDefined()')
      else if (a.type === 'empty') emit(3, "expect(text).toBe('')")
      else if (a.type === 'json-schema') {
        const validator = schemaNames.get(a)!
        emit(
          3,
          'expect(' + validator + '(body), JSON.stringify(' + validator + '.errors)).toBe(true)'
        )
      } else if (a.type === 'header' || a.type === 'body') {
        const wildcard = a.type === 'body' && a.parts.includes('*')
        let selection =
          a.type === 'header'
            ? 'response.headers.get(' + quote(a.header) + ') ?? undefined'
            : wildcard
              ? 'valuesAt(body, ' + quote(a.parts) + ')'
              : access('body', a.parts)
        if (wildcard) needsResponse = true
        if (Object.prototype.hasOwnProperty.call(a, 'match')) {
          needsResponse = true
          selection = wildcard
            ? selection + '.filter(value => matches(value, ' + valueCode(a.match) + '))'
            : 'matches(' +
              selection +
              ', ' +
              valueCode(a.match) +
              ') ? ' +
              selection +
              ' : undefined'
        }
        emit(3, 'const ' + (wildcard ? 'values' : 'value') + ' = ' + selection)
        if (a.whenPresent)
          emit(3, 'if (' + (wildcard ? '!values.length' : 'value === undefined') + ') skip()')
        const checks = Object.entries(a.check || {}).filter(([, value]) => value !== undefined)
        if (
          wildcard &&
          checks.length === 1 &&
          checks[0][0] === 'equals' &&
          !JSON.stringify(checks[0][1])?.includes('{{')
        ) {
          emit(3, 'expect(values).toContainEqual(' + quote(checks[0][1]) + ')')
        } else if (wildcard && a.check.exists !== false) {
          emit(3, 'const matching = values.filter(value => {')
          emit(4, 'try {')
          for (const line of check('value', a.check)) emit(5, line)
          emit(5, 'return true')
          emit(4, '} catch { return false }')
          emit(3, '})')
          emit(
            3,
            'expect(matching, "Response values: " + JSON.stringify(values)).not.toHaveLength(0)'
          )
        } else if (wildcard)
          emit(3, 'expect(values.filter(value => value !== undefined)).toHaveLength(0)')
        else for (const line of check('value', a.check)) emit(3, line)
      }
      emit(2, '})')
    }
    for (const assignment of request.assignments) {
      emit(2, '')
      emit(2, 'test(' + quote('Assigns ' + assignment.name) + ', () => {')
      emit(
        3,
        'expect(' +
          (assignmentResults.get(assignment) || assigned.get(assignment.name)) +
          ').toBeDefined()'
      )
      emit(2, '})')
    }
    if (!request.assertions.length && !request.assignments.length) {
      emit(2, '')
      emit(2, "test('receives an HTTP response', () => expect(response.status).toBeDefined())")
    }
    lines.splice(
      hookStart,
      0,
      ...Array.from(
        referencedAssignments,
        ([key, identifier]) =>
          '      if (' + identifier + ' === undefined) ' + identifier + ' = ' + envAccess(key)
      )
    )
    emit(1, '})')
    emit(1, '')
  }
  emit(0, '})')
  emit(0, '')
  if (assigned.size && usesEnvironment) {
    lines.splice(
      environmentPosition,
      0,
      '  const env = createEnv({',
      ...Array.from(
        assigned,
        ([key, identifier]) =>
          '    ' +
          (key === '__proto__' ? '[' + quote(key) + ']' : property(key)) +
          ': () => ' +
          identifier +
          ','
      ),
      '  })'
    )
  }
  let source = lines.join('\n')
  if (needsResponse)
    source = source.replace(
      "import { env } from './utils/env'",
      "import { env } from './utils/env'\nimport { readJson, valuesAt, matches } from './utils/response'"
    )
  if (needsSchema)
    source = source.replace(
      "import { env } from './utils/env'",
      "import { env } from './utils/env'\nimport { compileSchema } from './utils/schema'\n" +
        schemaImports.join('\n')
    )
  // Only import the response helpers that the emitted test uses.
  if (needsResponse) {
    const helpers = ['readJson', 'valuesAt', 'matches'].filter(n =>
      new RegExp('\\b' + n + '\\(').test(source)
    )
    source = source.replace(
      'import { readJson, valuesAt, matches }',
      'import { ' + helpers.join(', ') + ' }'
    )
  }
  const usesEnv = usesEnvironment
  if (!usesEnv) source = source.replace("import { env } from './utils/env'\n", '')
  else if (assigned.size)
    source = source.replace(
      "import { env } from './utils/env'",
      "import { createEnv } from './utils/env'"
    )
  if (needsStringify)
    source += [
      '',
      'function stringifyValue(value: unknown): string {',
      '  return typeof value === "object" ? JSON.stringify(value) : String(value)',
      '}',
      ''
    ].join('\n')
  const files: Record<string, string> = {
    'collection.test.ts': source,
    ...schemaFiles
  }
  if (usesEnv)
    files['utils/env.ts'] = [
      "import { randomUUID } from 'node:crypto'",
      '',
      '// PORTMAN_VARIABLES overrides PORTMAN_ prefixed variables and configured defaults.',
      'const defaults: Record<string, string> = ' + JSON.stringify(defaults, null, 2),
      'const environments: Record<string, Record<string, string>> = ' +
        JSON.stringify(Object.fromEntries(environments.map(e => [e.name, e.variables])), null, 2),
      'const selected = process.env.PORTMAN_ENV || ' + quote(environments[0]?.name || ''),
      'if (selected && !Object.prototype.hasOwnProperty.call(environments, selected)) throw new Error("Unknown environment: " + selected)',
      'const values: Record<string, string> = { ...defaults, ...(environments[selected] || {}) }',
      'const overrides: Record<string, string> = JSON.parse(process.env.PORTMAN_VARIABLES || "{}")',
      'function dynamicValue(key: string): string | undefined {',
      '  switch (key) {',
      '    case "$randomInt": return String(Math.floor(Math.random() * 1001))',
      '    case "$randomBoolean": return String(Math.random() < 0.5)',
      '    case "$randomUUID": case "$guid": return randomUUID()',
      '    case "$timestamp": return String(Math.floor(Date.now() / 1000))',
      '    case "$isoTimestamp": return new Date().toISOString()',
      '  }',
      '}',
      'export function createEnv(assigned: Record<string, () => unknown> = {}): Record<string, string> {',
      '  const resolve = (key: string, seen = new Set<string>()): string => {',
      '    if (seen.has(key)) throw new Error("Variable interpolation cycle: " + key)',
      '    const dynamic = dynamicValue(key)',
      '    if (dynamic !== undefined) return dynamic',
      '    const prefix = "PORTMAN_" + key.replace(/([a-z0-9])([A-Z])/g, "$1_$2")',
      '      .replace(/[^a-zA-Z0-9]+/g, "_").toUpperCase()',
      '    const assignedValue = Object.prototype.hasOwnProperty.call(assigned, key) ? assigned[key]() : undefined',
      '    const value = assignedValue !== undefined ? assignedValue',
      '      : Object.prototype.hasOwnProperty.call(overrides, key) ? overrides[key]',
      '      : process.env[prefix] ?? values[key]',
      '    if (value === undefined) throw new Error("Unresolved variable: " + key)',
      '    const next = new Set(seen).add(key)',
      '    const text = typeof value === "object" ? JSON.stringify(value) : String(value)',
      '    return text.replace(/\\{\\{([^{}]+)\\}\\}/g, (_, nested: string) => resolve(nested, next))',
      '  }',
      '  return new Proxy({}, { get: (_, key) => typeof key === "string" ? resolve(key) : undefined }) as Record<string, string>',
      '}',
      'export const env = createEnv()',
      ''
    ].join('\n')
  if (needsResponse) {
    const helpers: string[] = []
    if (/\breadJson\(/.test(source))
      helpers.push(
        'export async function readJson(response: Response): Promise<any> {',
        '  try { return await response.clone().json() }',
        '  catch (error) { if (error instanceof SyntaxError) return undefined; throw error }',
        '}',
        ''
      )
    if (/\bvaluesAt\(/.test(source))
      helpers.push(
        'export function valuesAt(value: any, parts: string[]): any[] {',
        '  return parts.reduce((values, part) => part === "*"',
        '    ? values.flatMap(v => Array.isArray(v) ? v : [])',
        '    : values.map(v => v == null ? undefined : v[part]), [value])',
        '}',
        ''
      )
    if (/\bmatches\(/.test(source))
      helpers.push("export { isDeepStrictEqual as matches } from 'node:util'", '')
    files['utils/response.ts'] = helpers.join('\n')
  }
  if (needsSchema)
    files['utils/schema.ts'] = [
      "import Ajv from 'ajv'",
      "import Ajv2020 from 'ajv/dist/2020'",
      "import addFormats from 'ajv-formats'",
      '',
      'const regExp = Object.assign((pattern: string, flags: string) => {',
      '  try { return new RegExp(pattern, flags) }',
      '  catch (error) { if (!flags.includes("u")) throw error; return new RegExp(pattern, flags.replace("u", "")) }',
      '}, { code: "function regExp(pattern, flags) { return new RegExp(pattern, flags) }" })',
      'export function compileSchema(schema: unknown, modern = false, formats: string[] = []) {',
      '  const Validator = modern ? Ajv2020 : Ajv',
      '  const ajv = new Validator({ strict: false, allErrors: true, code: { regExp } })',
      '  addFormats(ajv, { keywords: false })',
      '  for (const format of formats) if (!ajv.formats[format]) ajv.addFormat(format, true)',
      '  return ajv.compile(schema as object)',
      '}',
      ''
    ].join('\n')
  return files
}
