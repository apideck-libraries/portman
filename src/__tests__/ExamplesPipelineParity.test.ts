import fs from 'fs-extra'
import os from 'os'
import path from 'path'
import { createHash } from 'crypto'
import { Collection } from 'postman-collection'
import { Portman } from '../Portman'
import { exampleOptionFiles, exampleOptions } from './testUtils/exampleOptions'

function digest(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(value) ?? '')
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
            return { ...body, raw: JSON.parse(body.raw) }
          } catch {
            return body
          }
        })()
      : body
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
      description: digest((request.toJSON() as any).description || json.description),
      assertions: titles,
      scripts: digest(scripts)
    })
  })
  return result
}

// The snapshot is the reviewed list of accepted differences. Hashes retain sensitivity
// to changes in large bodies, headers, authentication and scripts.
function differences(legacy: Record<string, any[]>, next: Record<string, any[]>): unknown {
  const diff: Record<string, unknown> = {}
  for (const key of [...new Set([...Object.keys(legacy), ...Object.keys(next)])].sort()) {
    const a = legacy[key] || []
    const b = next[key] || []
    const changes: unknown[] = []
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (!a[i] || !b[i]) {
        changes.push({ legacy: a[i] || null, opencollection: b[i] || null })
        continue
      }
      const fields: Record<string, unknown> = {}
      for (const field of Object.keys(a[i])) {
        if (JSON.stringify(a[i][field]) !== JSON.stringify(b[i][field]))
          fields[field] = [a[i][field], b[i][field]]
      }
      if (Object.keys(fields).length) changes.push({ index: i, fields })
    }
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
        const a = summarize(await fs.readJson(common.output))
        const b = summarize(await fs.readJson(path.join(temp, 'next.json')))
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
