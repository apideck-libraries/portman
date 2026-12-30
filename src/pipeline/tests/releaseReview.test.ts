import { execFile } from 'child_process'
import http from 'http'
import { createRequire } from 'module'
import type { AddressInfo } from 'net'
import os from 'os'
import path from 'path'
import { promisify } from 'util'
import YAML from 'yaml'
import { Portman } from '../../Portman'
import type { PortmanOptions } from '../../types/PortmanOptions'
import fs from '../../utils/filesystem'
import type { ConversionReport } from '../core/model'
import { writeOpenCollection } from '../generators/opencollection/write'

const exec = promisify(execFile)
const example = path.resolve('examples/release-review')
const configFile = 'portman-config.release-review.json'
const newman = process.env.RELEASE_REVIEW_NEWMAN
const bruno = path.resolve('node_modules/.bin/bru')
const requireFromBruno = createRequire(require.resolve('@usebruno/cli/package.json'))

interface CapturedRequest {
  method: string
  url: URL
  headers: http.IncomingHttpHeaders
  body: string
}

let root: string
let origin: string
let server: http.Server
let observed: CapturedRequest[] = []

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-release-review-'))
  server = http.createServer(async (req, res) => {
    req.setEncoding('utf8')
    let body = ''
    for await (const chunk of req) body += chunk
    observed.push({
      method: req.method || '',
      url: new URL(req.url || '', origin),
      headers: req.headers,
      body
    })
    if (req.headers['x-mode'] === 'anonymous') {
      res.writeHead(req.headers.authorization ? 200 : 401).end()
    } else if (req.url?.includes('/orders/')) {
      res.writeHead(200, { 'Content-Type': 'application/json', 'X-Receipt': 'receipt-42' })
      res.end(JSON.stringify({ status: 'accepted', items: [{ id: '41' }, { id: '42' }] }))
    } else {
      res.writeHead(204).end()
    }
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  for (const file of ['fulfillment.openapi.yml', configFile]) {
    const text = await fs.readFile(path.join(example, file), 'utf8')
    await fs.writeFile(path.join(root, file), text.replace(/http:\/\/127\.0\.0\.1:8080/g, origin))
  }
})

afterAll(async () => {
  if (server?.listening) await new Promise<void>(resolve => server.close(() => resolve()))
  if (root) await fs.remove(root)
})

async function generate(name: string, options: PortmanOptions, legacy = false) {
  const output = path.join(root, name)
  const report = output + '.report.json'
  const portman = new Portman({
    oaLocal: path.join(root, 'fulfillment.openapi.yml'),
    portmanConfigPath: path.join(root, configFile),
    postmanConfigPath: path.resolve('postman-config.default.json'),
    includeTests: true,
    output,
    conversionReport: report,
    ...options
  })
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  try {
    if (legacy) await portman.run()
    else await portman.runOpenCollection()
  } finally {
    log.mockRestore()
    warn.mockRestore()
    if (portman.portmanTmpRoot) await fs.remove(portman.portmanTmpRoot)
  }
  return { output, report }
}

async function runClient(program: string, args: string[], cwd: string) {
  try {
    const { stdout } = await exec(program, args, {
      cwd,
      timeout: 30000,
      env: { ...process.env, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' }
    })
    return { exitCode: 0, stdout }
  } catch (error) {
    const failure = error as {
      code?: string | number
      killed?: boolean
      signal?: string
      stdout?: string
      stderr?: string
    }
    if (typeof failure.code !== 'number') {
      throw new Error(
        `Client failed (code=${failure.code}, killed=${failure.killed}, signal=${failure.signal}): ${(failure.stderr || '').slice(-4000)}\n${(failure.stdout || '').slice(-4000)}`
      )
    }
    return { exitCode: failure.code, stdout: failure.stdout + '\n' + failure.stderr }
  }
}

// Execute the portable subset emitted by the exporter using the request lines,
// headers and body from disk. Resolve declarations before sending to loopback.
async function sendHttpArtifact(file: string) {
  const [declarations, ...requests] = (await fs.readFile(file, 'utf8')).split(/^### /m)
  const variables = new Map(
    Array.from(declarations.matchAll(/^@(\S+) = (.*)$/gm), ([, name, value]) => [name, value])
  )
  expect(requests).toHaveLength(5)
  for (const request of requests) {
    const text = request.trimEnd().replace(/\{\{([^{}]+)\}\}/g, (_match, name: string) => {
      const value = variables.get(name)
      if (value === undefined) throw new Error('Undefined HTTP variable ' + name)
      return value
    })
    const requestStart = text.indexOf('\n') + 1
    const bodyStart = text.indexOf('\n\n', requestStart)
    const head = bodyStart === -1 ? text.slice(requestStart) : text.slice(requestStart, bodyStart)
    const [requestLine, ...headerLines] = head.split('\n')
    const [method, target] = requestLine.split(' ')
    const url = new URL(target)
    expect(url.origin).toBe(origin)
    const headers = headerLines.map(line => {
      const colon = line.indexOf(':')
      return [line.slice(0, colon), line.slice(colon + 1).trimStart()] as [string, string]
    })
    const response = await fetch(url, {
      method,
      headers,
      body: bodyStart === -1 ? undefined : text.slice(bodyStart + 2),
      redirect: 'manual'
    })
    await response.arrayBuffer()
  }
}

const clients = [
  { name: 'legacy Postman', file: 'legacy.json', kind: 'newman', legacy: true },
  { name: 'OpenCollection Postman', file: 'postman.json', kind: 'newman' },
  { name: 'Bruno', file: 'bruno', kind: 'bruno', format: 'bruno' },
  { name: 'Bruno JSON', file: 'bruno.json', kind: 'bruno', format: 'bruno-json' },
  {
    name: 'OpenCollection directory',
    file: 'open-directory',
    kind: 'bruno',
    format: 'opencollection',
    layout: 'directory' as const
  },
  {
    name: 'OpenCollection bundle',
    file: 'open-bundle.yml',
    kind: 'bruno',
    format: 'opencollection',
    layout: 'bundled' as const
  },
  { name: 'portable HTTP', file: 'requests.http', kind: 'http', format: 'http' }
]

for (const client of clients) {
  const suite = client.kind === 'newman' && !newman ? describe.skip : describe
  suite(client.name, () => {
    let captures: CapturedRequest[]
    let result: Awaited<ReturnType<typeof runClient>> | undefined
    let report: ConversionReport | undefined

    beforeAll(async () => {
      observed = []
      const artifact = await generate(
        client.file,
        {
          format: client.format,
          layout: client.layout,
          ...(client.kind === 'http'
            ? { compatibility: 'warn', filterFile: path.join(example, 'http-filter.json') }
            : {})
        },
        client.legacy
      )
      if (!client.legacy) report = await fs.readJson(artifact.report)
      if (client.kind === 'newman') {
        result = await runClient(newman!, ['run', artifact.output, '--ignore-redirects'], root)
      } else if (client.kind === 'http') {
        await sendHttpArtifact(artifact.output)
      } else {
        let collection = artifact.output
        if (client.layout === 'bundled') {
          // Bruno CLI reads directory collections. Unpack the emitted bundle first.
          const parsed = YAML.parse(await fs.readFile(collection, 'utf8'))
          expect(parsed.bundled).toBe(true)
          collection = path.join(root, 'unpacked-bundle')
          writeOpenCollection(parsed, collection, 'directory')
        } else if (client.format === 'bruno-json') {
          // Use the same file writer as Bruno CLI's import command.
          const { writeCollectionLegacy } = requireFromBruno('@usebruno/io')
          collection = path.join(root, 'imported-bruno-json')
          await writeCollectionLegacy(await fs.readJson(artifact.output), collection, {
            format: 'bru'
          })
        }
        result = await runClient(bruno, ['run', '-r', '--env', 'Environment 1'], collection)
      }
      captures = [...observed]
    }, 60000)

    function request(endpoint: string, anonymous = false) {
      const matching = captures.filter(
        req =>
          req.url.pathname.split('/')[2] === endpoint &&
          (req.headers['x-mode'] === 'anonymous') === anonymous
      )
      expect(matching).toHaveLength(1)
      return matching[0]
    }

    it('sends each operation and the named variation once', () => {
      expect(captures).toHaveLength(client.kind === 'http' ? 5 : 6)
      expect(request('orders').method).toBe('POST')
      expect(request('orders', true).method).toBe('POST')
      expect(request('confirmations').method).toBe('POST')
      expect(request('health').method).toBe('GET')
      expect(request('session').method).toBe('GET')
      if (client.kind !== 'http') expect(request('attachments').method).toBe('POST')
    })

    it('sends the overwritten base URL', () => {
      expect(request('orders').url.pathname.split('/')[1]).toBe('alternate')
    })

    it('sends the overwritten path variable', () => {
      expect(request('orders').url.pathname.split('/')[3]).toBe('42')
    })

    if (client.format === 'opencollection') {
      it('records Bruno dropping the OpenCollection query parameter values', () => {
        expect(request('orders').url.searchParams.getAll('tag')).toEqual([])
      })
    } else {
      it('overwrites repeated query values in order and inserts an additional value', () => {
        expect(request('orders').url.searchParams.getAll('tag')).toEqual([
          'first',
          'second',
          'third'
        ])
      })
    }

    it.each(['preview', 'obsolete'])('omits query parameter %s', key => {
      expect(request('orders').url.searchParams.has(key)).toBe(false)
    })

    it('appends to the existing request header', () => {
      expect(request('orders').headers['x-trace']).toBe('original-updated')
    })

    it.each(['x-debug', 'x-obsolete', 'x-skip'])('omits header %s', key => {
      expect(request('orders').headers[key]).toBeUndefined()
    })

    it('replaces values by key', () => {
      expect(request('orders').headers['x-key-replacement']).toBe('after-key-replacement')
    })

    it('applies raw replacements', () => {
      expect(request('orders').headers['x-raw-replacement']).toBe('after-raw-replacement')
    })

    it('replaces values by their original value', () => {
      expect(request('orders').headers['x-value-replacement']).toBe('after-value-replacement')
    })

    it('sends the overwritten JSON fields', () => {
      const { body, headers } = request('orders')
      expect(headers['content-type']).toMatch(/^application\/json\b/)
      expect(JSON.parse(body)).toEqual({
        address: { line: "Rue de l'Église" },
        quantities: [1, 3],
        expedited: false,
        source: 'release-review'
      })
    })

    it('sends the overwritten URL-encoded fields', () => {
      const { body, headers } = request('confirmations')
      expect(headers['content-type']).toMatch(/^application\/x-www-form-urlencoded\b/)
      expect(Array.from(new URLSearchParams(body))).toEqual([
        ['label', 'original + confirmed'],
        ['priority', 'high']
      ])
    })

    if (client.kind !== 'http') {
      it('sends the overwritten multipart fields and a matching boundary', async () => {
        const { body, headers } = request('attachments')
        const contentType = String(headers['content-type'])
        expect(contentType).toMatch(/^multipart\/form-data;\s*boundary=/)
        const form = await new Response(body, {
          headers: { 'Content-Type': contentType }
        }).formData()
        const fields: [string, FormDataEntryValue][] = []
        form.forEach((value, name) => fields.push([name, value]))
        expect(fields).toEqual([
          ['label', 'attachment'],
          ['priority', 'high']
        ])
      })

      it('sends the basic credentials at request scope', () => {
        expect(request('attachments').headers.authorization).toBe('Basic cmV2aWV3OmR1bW15')
      })

      it('passes the exported contract and content checks in the client', () => {
        expect(result).toEqual({ exitCode: 0, stdout: expect.stringContaining('receipt-') })
        expect(result?.stdout).toContain('Schema is valid')
        expect(result?.stdout).toContain('401')
      })
    } else {
      it('reports the omitted portable HTTP assertions', () => {
        expect(report?.omittedAssertions.map(item => item.name)).toEqual(
          expect.arrayContaining([
            expect.stringContaining('Schema is valid'),
            expect.stringContaining('401')
          ])
        )
      })
    }

    it('sends the overwritten request bearer token', () => {
      expect(request('orders').headers.authorization).toBe('Bearer request-token')
    })

    it('sends the inherited collection bearer token', () => {
      expect(request('session').headers.authorization).toBe('Bearer collection-token')
    })

    it('replaces bearer authentication on API key requests', () => {
      expect(request('confirmations').headers.authorization).toBeUndefined()
    })
    it('sends the API key in the query', () => {
      expect(request('confirmations').url.searchParams.getAll('key')).toEqual(['query-key'])
    })

    if (client.legacy) {
      it('records legacy attaching collection auth to an explicitly public operation', () => {
        expect(request('health').headers.authorization).toBe('Bearer collection-token')
      })
    } else {
      it('sends public requests without credentials', () => {
        expect(request('health').headers.authorization).toBeUndefined()
      })
    }

    it('removes credentials from the anonymous variation', () => {
      expect(request('orders', true).headers.authorization).toBeUndefined()
    })
  })
}

it('reports multipart as unsupported when exporting the complete fixture to portable HTTP', async () => {
  const output = 'unfiltered.http'
  await expect(generate(output, { format: 'http', compatibility: 'warn' })).rejects.toThrow(
    'Unsupported .http body: multipart-form'
  )
  const report: ConversionReport = await fs.readJson(path.join(root, output + '.report.json'))
  expect(report.issues).toContainEqual(
    expect.objectContaining({ severity: 'error', capability: 'request-body' })
  )
  expect(await fs.pathExists(path.join(root, output))).toBe(false)
})
