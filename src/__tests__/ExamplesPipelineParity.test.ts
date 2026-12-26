import fs from '../utils/filesystem'
import os from 'os'
import path from 'path'
import { Collection, Request } from 'postman-collection'
import { Portman } from '../Portman'
import { exampleOptionFiles, exampleOptions } from './testUtils/exampleOptions'
import { createBehaviorRunner, BehaviorResponse } from './testUtils/postmanBehavior'
import { assignmentSources } from './testUtils/assignmentSources'

function canonical(value: any): any {
  return Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map(key => [key, canonical(value[key])])
        )
      : value
}

function summarize(raw: any): Record<string, any[]> {
  const result: Record<string, any[]> = {}
  new Collection(raw).forEachItem(item => {
    const request = item.request
    const url = request.url.toString()
    const base = url.split('?')[0].replace(/^\{\{[^}]+\}\}|^https?:\/\/[^/]+/i, '')
    const key = request.method + ' ' + (base || '/')
    const json = item.toJSON() as any
    const scripts = (json.event || []).map((event: any) => ({
      phase: event.listen,
      code: Array.isArray(event.script?.exec)
        ? event.script.exec.join('\n')
        : event.script?.exec || ''
    }))
    const titles = scripts.flatMap((script: any) =>
      [...script.code.matchAll(/pm\.test\(\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g)].map(
        match => match[1]
      )
    )
    const headers = request.headers
      .toJSON()
      .map((h: any) => [h.key.toLowerCase(), h.value, !!h.disabled])
      .sort((a: any, b: any) => String(a[0]).localeCompare(String(b[0])))
    const body = request.body?.toJSON()
    const normalizedBody = body?.raw
      ? (() => {
          try {
            // Postman permits unquoted dynamic variables in JSON bodies.
            let quoted = false
            let escaped = false
            let safe = ''
            for (let i = 0; i < body.raw.length; i++) {
              const c = body.raw[i]
              if (!quoted && body.raw.slice(i, i + 2) === '{{') {
                const end = body.raw.indexOf('}}', i + 2)
                if (end !== -1) {
                  safe += JSON.stringify(body.raw.slice(i, end + 2))
                  i = end + 1
                  continue
                }
              }
              safe += c
              if (escaped) escaped = false
              else if (c === '\\' && quoted) escaped = true
              else if (c === '"') quoted = !quoted
            }
            return { mode: body.mode, raw: JSON.parse(safe) }
          } catch {
            return { mode: body.mode, raw: body.raw }
          }
        })()
      : body && Object.keys(body).length
        ? body
        : undefined
    const description = (request.toJSON() as any).description || json.description
    ;(result[key] ||= []).push({
      name: item.name,
      url,
      headers: canonical(headers),
      body: canonical(normalizedBody),
      auth: canonical(
        (() => {
          const auth = item.getAuth()?.toJSON() as any
          if (!auth) return undefined
          return {
            type: auth.type,
            attributes: (auth[auth.type] || []).map((a: any) => [a.key, a.value]).sort()
          }
        })()
      ),
      description: canonical(
        description && typeof description === 'object' && !description.content
          ? undefined
          : description
      ),
      assertions: titles
    })
  })
  return result
}

function scriptRequests(raw: any) {
  const requests = new Map<string, { request: any; events: any[] }[]>()
  const walk = (items: any[], inherited: any[]) => {
    for (const item of items || []) {
      const events = [...inherited, ...(item.event || [])]
      if (item.item) walk(item.item, events)
      else if (item.request) {
        const request = new Request(item.request)
        const url = request.url
          .toString()
          .split('?')[0]
          .replace(/^\{\{[^}]+\}\}|^https?:\/\/[^/]+/i, '')
        const key = request.method + ' ' + (url || '/') + ' ' + item.name
        const tests = [
          ...events.filter(event => event.listen === 'prerequest'),
          ...events.filter(event => event.listen === 'test')
        ]
        const entries = requests.get(key) || []
        entries.push({ request: request.toJSON(), events: tests })
        requests.set(key, entries)
      }
    }
  }
  walk(raw.item, raw.event || [])
  return requests
}

const responses: BehaviorResponse[] = [
  {
    code: 200,
    body: JSON.stringify({
      id: 42,
      name: 'Alice',
      resource: 'leads',
      status_code: 200,
      data: { id: 'lead-42', name: 'Alice', websites: [{ url: 'http://example.com' }] }
    }),
    headers: [
      { key: 'Content-Type', value: 'application/json' },
      { key: 'X-Request-Id', value: 'abc' },
      { key: 'Operation-Location', value: '/operations/123' }
    ],
    responseTime: 20
  },
  {
    code: 500,
    body: JSON.stringify({ error: 'failure', data: { websites: [] } }),
    headers: [{ key: 'Content-Type', value: 'application/json' }],
    responseTime: 10000
  }
]

async function compareScriptBehavior(legacy: any, next: any) {
  const a = scriptRequests(legacy)
  const b = scriptRequests(next)
  const runner = await createBehaviorRunner()
  const differences: unknown[] = []
  try {
    for (const [key, entries] of a) {
      const others = b.get(key)
      if (!others || entries.length !== others.length) {
        differences.push({ key, error: 'Request missing or duplicated in OpenCollection' })
        continue
      }
      for (let i = 0; i < entries.length; i++) {
        for (const [fixture, response] of responses.entries()) {
          const first = await runner.run(entries[i].events, entries[i].request, response)
          const second = await runner.run(others[i].events, others[i].request, response)
          if (first.error || second.error || JSON.stringify(first) !== JSON.stringify(second)) {
            const oldChecks = new Map(first.assertions.map(a => [a.name, a]))
            const newChecks = new Map(second.assertions.map(a => [a.name, a]))
            const checks = [...new Set([...oldChecks.keys(), ...newChecks.keys()])]
              .filter(
                name => JSON.stringify(oldChecks.get(name)) !== JSON.stringify(newChecks.get(name))
              )
              .map(name => ({
                name,
                legacy: oldChecks.get(name),
                opencollection: newChecks.get(name)
              }))
            differences.push({
              key,
              fixture,
              checks: checks.slice(0, 4),
              checkCount: checks.length,
              errors: [first.error, second.error],
              variables: [first.variables, second.variables],
              environment: [first.environment, second.environment],
              globals: [first.globals, second.globals]
            })
          }
        }
      }
    }
  } finally {
    runner.dispose()
  }
  for (const key of b.keys())
    if (!a.has(key)) differences.push({ key, error: 'Request missing in legacy collection' })
  return differences.length ? { count: differences.length, examples: differences.slice(0, 3) } : []
}

async function compareFailedResponseAssignments(legacy: any, next: any) {
  const first = scriptRequests(legacy)
  const second = scriptRequests(next)
  const runner = await createBehaviorRunner()
  const fixtures: BehaviorResponse[] = [
    {
      code: 502,
      body: '<html><body>Bad Gateway</body></html>',
      headers: [
        { key: 'Content-Type', value: 'text/html' },
        { key: 'Operation-Location', value: '/operations/123' }
      ],
      responseTime: 20
    },
    {
      code: 204,
      body: '',
      headers: [{ key: 'Operation-Location', value: '/operations/123' }],
      responseTime: 20
    }
  ]
  try {
    for (const [name, expected] of [
      ['Create lead', ['leadsAdd.company_name']],
      ['Get lead', ['leadResponse', 'leadsOneOperationLocation']]
    ] as const) {
      const key = [...first.keys()].find(key => key.endsWith(' ' + name))
      expect(key).toBeDefined()
      const a = first.get(key!)![0]
      const b = second.get(key!)![0]
      for (const response of fixtures) {
        const oldResult = await runner.run(a.events, a.request, response)
        const newResult = await runner.run(b.events, b.request, response)
        expect(oldResult.error).toBeUndefined()
        expect(newResult.error).toBeUndefined()
        for (const variable of expected)
          expect(Object.prototype.hasOwnProperty.call(oldResult.variables, variable)).toBe(true)
        expect(newResult.variables).toEqual(oldResult.variables)
      }
    }
  } finally {
    runner.dispose()
  }
}

async function compareChainedBehavior(legacy: any, next: any) {
  const first = scriptRequests(legacy)
  const second = scriptRequests(next)
  const runner = await createBehaviorRunner()
  let oldState: any = {}
  let newState: any = {}
  const results: unknown[] = []
  const resolveUrl = (request: any, variables: Record<string, unknown> = {}) =>
    new Request(request).url
      .toString()
      .replace(/\{\{([^{}]+)\}\}/g, (token, key: string) =>
        Object.prototype.hasOwnProperty.call(variables, key) ? String(variables[key]) : token
      )
  try {
    for (const [key, requests] of first) {
      const matches = second.get(key) || []
      for (let index = 0; index < requests.length; index++) {
        const a = requests[index]
        const b = matches[index]
        if (!b) {
          results.push({ key, error: 'Missing request' })
          continue
        }
        const urls = [
          resolveUrl(a.request, oldState.variables),
          resolveUrl(b.request, newState.variables)
        ]
        const oldResult = await runner.run(a.events, a.request, responses[0], oldState)
        const newResult = await runner.run(b.events, b.request, responses[0], newState)
        if (urls[0] !== urls[1] || JSON.stringify(oldResult) !== JSON.stringify(newResult))
          results.push({ key, urls, legacy: oldResult, opencollection: newResult })
        oldState = oldResult
        newState = newResult
      }
    }
  } finally {
    runner.dispose()
  }
  return results
}

function enabledQueries(raw: any): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  new Collection(raw).forEachItem(item => {
    result[item.name] = item.request.url.query
      .toJSON()
      .filter((entry: any) => !entry.disabled)
      .map((entry: any) => [entry.key, entry.value])
  })
  return result
}

function variationFolders(raw: any): unknown[] {
  const describeItem = (item: any): unknown =>
    item.item ? { name: item.name, items: item.item.map(describeItem) } : item.name
  return (raw.item || []).filter((item: any) => item.name === 'Variation Tests').map(describeItem)
}

function folderStructure(raw: any) {
  const paths: string[] = []
  const requests: string[] = []
  const walk = (items: any[], parent: string[]) => {
    for (const item of items || []) {
      if (!item.item) {
        if (item.request) {
          const request = new Request(item.request)
          const url = request.url
            .toString()
            .split('?')[0]
            .replace(/^\{\{[^}]+\}\}|^https?:\/\/[^/]+/i, '')
          requests.push([parent.join('/'), request.method, url, item.name].join(' | '))
        }
        continue
      }
      const current = [...parent, item.name]
      paths.push(current.join('/'))
      walk(item.item, current)
    }
  }
  walk(raw.item, [])
  return {
    topLevel: (raw.item || []).map((item: any) => item.name),
    paths: paths.sort(),
    requests: requests.sort()
  }
}

function assignedVariables(raw: any): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  new Collection(raw).forEachItem(item => {
    const scripts = ((item.toJSON() as any).event || [])
      .flatMap((event: any) => event.script?.exec || [])
      .join('\n')
    if (!scripts.includes('pm.collectionVariables.set')) return
    const sources = assignmentSources(scripts, item.request.toJSON())
    for (const [name, source] of Object.entries(sources))
      if (source.source === 'unknown')
        throw new Error(
          'Unrecognized assignment source for ' +
            item.name +
            ' / ' +
            name +
            ': ' +
            JSON.stringify(source)
        )
    if (Object.keys(sources).length) {
      const url = item.request.url
        .toString()
        .split('?')[0]
        .replace(/^\{\{[^}]+\}\}|^https?:\/\/[^/]+/i, '')
      const key = item.request.method + ' ' + (url || '/')
      const entries = (result[key] ||= []) as unknown[]
      entries.push(sources)
    }
  })
  return result
}

function differences(legacy: Record<string, any[]>, next: Record<string, any[]>): unknown {
  const diff: Record<string, unknown> = {}
  for (const key of [...new Set([...Object.keys(legacy), ...Object.keys(next)])].sort()) {
    const a = legacy[key] || []
    const b = next[key] || []
    const changes: unknown[] = []
    const remaining = b.map((value, index) => ({ value, index }))
    const pairs: { legacy: any; next: any; index: number }[] = []
    const unmatched: { value: any; index: number }[] = []
    a.forEach((value, index) => {
      const match = remaining.findIndex(entry => entry.value.name === value.name)
      if (match < 0) unmatched.push({ value, index })
      else {
        const [entry] = remaining.splice(match, 1)
        pairs.push({ legacy: value, next: entry.value, index })
      }
    })
    for (const entry of unmatched) {
      const next = remaining.shift()
      pairs.push({ legacy: entry.value, next: next?.value, index: entry.index })
    }
    for (const entry of remaining)
      pairs.push({ legacy: undefined, next: entry.value, index: entry.index })
    for (const pair of pairs.sort((x, y) => x.index - y.index)) {
      if (!pair.legacy || !pair.next) {
        changes.push({ legacy: pair.legacy || null, opencollection: pair.next || null })
        continue
      }
      const fields: Record<string, unknown> = {}
      for (const field of Object.keys(pair.legacy)) {
        if (JSON.stringify(pair.legacy[field]) !== JSON.stringify(pair.next[field]))
          fields[field] = [pair.legacy[field], pair.next[field]]
      }
      if (Object.keys(fields).length) changes.push({ index: pair.index, fields })
    }
    const common = new Set(
      a.map(entry => entry.name).filter(name => b.some(entry => entry.name === name))
    )
    const orderA = a.map(entry => entry.name).filter(name => common.has(name))
    const orderB = b.map(entry => entry.name).filter(name => common.has(name))
    if (JSON.stringify(orderA) !== JSON.stringify(orderB)) changes.push({ order: [orderA, orderB] })
    if (changes.length) diff[key] = changes
  }
  return diff
}

describe('Example pipeline compatibility', () => {
  it('distinguishes assignment sources even when names match', () => {
    const legacy = 'const _res = jsonData?.data?.id; pm.collectionVariables.set("saved", _res);'
    const changed =
      'const value = at(pm.response.json(), ["data", "other"]); pm.collectionVariables.set("saved", value);'
    expect(assignmentSources(legacy, {})).toEqual({
      saved: { source: 'response.body', path: ['data', 'id'] }
    })
    expect(assignmentSources(changed, {})).not.toEqual(assignmentSources(legacy, {}))
  })

  it('runs matching assertions against a passing and a failing response', async () => {
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-behavior-'))
    const runner = await createBehaviorRunner()
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
    try {
      const local = path.join(temp, 'openapi.json')
      const config = path.join(temp, 'config.json')
      await fs.writeJson(local, {
        openapi: '3.0.3',
        info: { title: 'Behavior', version: '1' },
        servers: [{ url: 'https://example.com' }],
        paths: {
          '/users': {
            get: {
              operationId: 'getUsers',
              responses: {
                '200': {
                  description: 'OK',
                  headers: { 'X-Request-Id': { required: true, schema: { type: 'string' } } },
                  content: {
                    'application/json': {
                      schema: {
                        type: 'object',
                        required: ['id'],
                        properties: { id: { type: 'integer' } }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      })
      await fs.writeJson(config, {
        tests: {
          contractTests: [
            {
              openApiOperationId: 'getUsers',
              statusSuccess: { enabled: true },
              contentType: { enabled: true },
              jsonBody: { enabled: true },
              schemaValidation: { enabled: true },
              headersPresent: { enabled: true }
            }
          ]
        },
        assignVariables: [
          {
            openApiOperationId: 'getUsers',
            collectionVariables: [{ name: 'userId', responseBodyProp: 'id' }]
          }
        ]
      })
      const common = {
        oaLocal: local,
        portmanConfigPath: config,
        postmanConfigPath: path.resolve('postman-config.default.json'),
        includeTests: true,
        runNewman: false,
        syncPostman: false,
        warn: true
      }
      const legacy = new Portman({ ...common, output: path.join(temp, 'legacy.json') })
      await legacy.run()
      const next = new Portman({
        ...common,
        output: path.join(temp, 'next.json'),
        format: 'postman'
      })
      await next.runOpenCollection()
      const a = await fs.readJson(path.join(temp, 'legacy.json'))
      const b = await fs.readJson(path.join(temp, 'next.json'))
      expect(assignedVariables(b)).toEqual(assignedVariables(a))
      const first = [...scriptRequests(a).values()][0][0]
      const second = [...scriptRequests(b).values()][0][0]
      for (const [index, response] of [
        {
          code: 200,
          body: '{"id":42}',
          headers: [
            { key: 'Content-Type', value: 'application/json' },
            { key: 'X-Request-Id', value: 'abc' }
          ],
          responseTime: 20
        },
        {
          code: 500,
          body: '{"id":"wrong"}',
          headers: [{ key: 'Content-Type', value: 'text/plain' }],
          responseTime: 10000
        }
      ].entries()) {
        const oldResult = await runner.run(first.events, first.request, response)
        const newResult = await runner.run(second.events, second.request, response)
        expect(newResult).toEqual(oldResult)
        expect(oldResult.error).toBeUndefined()
        expect(oldResult.assertions.length).toBeGreaterThan(0)
        expect(oldResult.assertions.some(a => !a.passed)).toBe(index === 1)
        if (index === 0) {
          const altered = second.events.map(event => ({
            ...event,
            script: {
              ...event.script,
              exec: (Array.isArray(event.script?.exec)
                ? event.script.exec.join('\n')
                : event.script?.exec || ''
              ).replace(/pm\.response\.code/g, '418')
            }
          }))
          const changed = await runner.run(altered, second.request, response)
          expect(changed.assertions).not.toEqual(oldResult.assertions)
        }
      }
    } finally {
      runner.dispose()
      log.mockRestore()
      await fs.remove(temp)
    }
  }, 30000)

  it.each(exampleOptionFiles)(
    '%s',
    async file => {
      const options = exampleOptions(file)
      const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-parity-'))
      if (options.portmanConfigFile) {
        const configText = await fs.readFile(options.portmanConfigFile, 'utf8')
        const localText = configText
          .split('https://raw.githubusercontent.com/apideck-libraries/portman/main/')
          .join('./')
        if (localText !== configText) {
          const localConfig = path.join(temp, 'config' + path.extname(options.portmanConfigFile))
          await fs.writeFile(localConfig, localText)
          options.portmanConfigFile = localConfig
        }
      }
      const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
      const exit = jest.spyOn(process, 'exit').mockImplementation(code => {
        throw new Error('Unexpected process exit: ' + code)
      })
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
      try {
        const common = {
          ...options,
          oaLocal: options.local || '',
          oaUrl: options.url || '',
          portmanConfigPath:
            options.portmanConfigFile || path.resolve('portman-config.default.json'),
          postmanConfigPath:
            options.postmanConfigFile || path.resolve('postman-config.default.json'),
          runNewman: false,
          syncPostman: false,
          includeTests: options.includeTests !== false,
          warn: true,
          output: path.join(temp, 'legacy.json')
        }
        const legacy = new Portman(common)
        await legacy.run()
        const next = new Portman({
          ...common,
          output: path.join(temp, 'next.json'),
          format: 'postman'
        })
        await next.runOpenCollection()
        const legacyData = await fs.readJson(common.output)
        const nextData = await fs.readJson(path.join(temp, 'next.json'))
        expect(folderStructure(nextData)).toEqual(folderStructure(legacyData))
        expect(await compareScriptBehavior(legacyData, nextData)).toEqual([])
        if (file.includes('testsuite-assign-variables'))
          await compareFailedResponseAssignments(legacyData, nextData)
        if (file.includes('testsuite-assign-overwrite'))
          expect(await compareChainedBehavior(legacyData, nextData)).toEqual([])
        if (file.includes('testsuite-fuzzing-tests') || file.includes('testsuite-variation-tests'))
          expect(variationFolders(nextData)).toEqual(variationFolders(legacyData))
        expect(assignedVariables(nextData)).toEqual(assignedVariables(legacyData))
        if (file === 'examples/cli-filtering/portman-cli-options.json')
          expect(enabledQueries(nextData)).toEqual(enabledQueries(legacyData))
        const a = summarize(legacyData)
        const b = summarize(nextData)
        if (file === 'examples/testsuite-assign-overwrite/portman-cli-options.json') {
          // Legacy keeps camelCase on requests even when collection auth
          // uses snakeCase. The new pipeline consistently uses the latter.
          const rootToken = legacyData.auth?.bearer?.find(
            (entry: any) => entry.key === 'token'
          )?.value
          expect(rootToken).toBe('{{bearer_token}}')
          for (const entries of Object.values(a))
            for (const entry of entries) {
              const auth = entry.auth
              if (
                auth?.type === 'bearer' &&
                auth.attributes?.length === 1 &&
                auth.attributes[0][0] === 'token' &&
                auth.attributes[0][1] === '{{bearerToken}}'
              )
                auth.attributes = [['token', rootToken]]
            }
        }
        expect(Object.keys(a).length).toBeGreaterThan(0)
        expect(Object.keys(b).length).toBeGreaterThan(0)
        expect(differences(a, b)).toEqual({})
      } finally {
        exit.mockRestore()
        log.mockRestore()
        warn.mockRestore()
        await fs.remove(temp)
      }
    },
    120000
  )
})
