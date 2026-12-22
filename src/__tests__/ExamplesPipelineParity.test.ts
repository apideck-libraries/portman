import fs from 'fs-extra'
import os from 'os'
import path from 'path'
import { createHash } from 'crypto'
import { Collection } from 'postman-collection'
import { Portman } from '../Portman'
import { exampleOptionFiles, exampleOptions } from './testUtils/exampleOptions'

function digest(value: unknown): string {
  const canonical = (value: any): any =>
    Array.isArray(value)
      ? value.map(canonical)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map(key => [key, canonical(value[key])])
          )
        : value
  return createHash('sha256')
    .update(JSON.stringify(canonical(value)) ?? '')
    .digest('hex')
    .slice(0, 16)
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
      headers: digest(headers),
      body: digest(normalizedBody),
      auth: digest(
        (() => {
          const auth = item.getAuth()?.toJSON() as any
          if (!auth) return undefined
          return {
            type: auth.type,
            attributes: (auth[auth.type] || []).map((a: any) => [a.key, a.value]).sort()
          }
        })()
      ),
      description: digest(
        description && typeof description === 'object' && !description.content
          ? undefined
          : description
      ),
      assertions: titles,
      scripts: digest(scripts)
    })
  })
  return result
}

// The snapshot is the reviewed list of accepted differences. Hashes retain sensitivity
// to changes in large bodies, headers, authentication and scripts.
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

function assignedVariables(raw: any): Record<string, string[]> {
  const result: Record<string, string[]> = {}
  new Collection(raw).forEachItem(item => {
    const scripts = ((item.toJSON() as any).event || [])
      .flatMap((event: any) => event.script?.exec || [])
      .join('\n')
    const names = [...scripts.matchAll(/pm\.collectionVariables\.set\(["']([^"']+)["']/g)].map(
      match => match[1]
    )
    if (names.length) result[item.name] = names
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
        if (file.includes('testsuite-fuzzing-tests') || file.includes('testsuite-variation-tests'))
          expect(variationFolders(nextData)).toEqual(variationFolders(legacyData))
        if (
          file.includes('testsuite-assign-overwrite') ||
          file.includes('testsuite-assign-variables')
        )
          expect(assignedVariables(nextData)).toEqual(assignedVariables(legacyData))
        if (file === 'examples/cli-filtering/portman-cli-options.json')
          expect(enabledQueries(nextData)).toEqual(enabledQueries(legacyData))
        const a = summarize(legacyData)
        const b = summarize(nextData)
        expect(Object.keys(a).length).toBeGreaterThan(0)
        expect(Object.keys(b).length).toBeGreaterThan(0)
        expect(differences(a, b)).toMatchSnapshot()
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
