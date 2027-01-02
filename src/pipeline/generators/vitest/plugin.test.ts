import { execFile } from 'child_process'
import { promisify } from 'util'
import * as fs from 'fs/promises'
import os from 'os'
import path from 'path'
import { enrichmentFixture } from '../../../__tests__/testUtils/enrichmentFixtures'
import { CompatibilityError } from '../shared/render'
import { VitestPlugin } from './plugin'
import { CollectionPipeline } from '../../pipeline'

const execFileAsync = promisify(execFile)

it('registers a directory artifact', () => {
  const pipeline = new CollectionPipeline()
  expect(pipeline.outputArtifact('vitest').extension({ format: 'vitest' })).toBe('')
})

it('reports unsupported scripts and custom assertions', () => {
  const { collection, op } = enrichmentFixture()
  op.scripts = [{ runtime: 'postman', phase: 'tests', code: 'pm.test("custom", () => {})' }]
  op.assertions = [
    { type: 'body', name: 'custom', path: 'id', check: { custom: 'to.be.a("number")' } }
  ]
  const plugin = new VitestPlugin()
  expect(() => plugin.export(collection, { format: 'vitest' })).toThrow(CompatibilityError)
  const result = plugin.export(collection, { format: 'vitest', compatibility: 'warn' })
  expect(result.report.omittedAssertions).toEqual([{ requestId: op.requestId, name: 'custom' }])
  expect(result.report.issues.map(i => i.capability)).toEqual(['custom-script', 'assertion'])
})

it('emits independent assertions even when their names are identical', () => {
  const { collection, op } = enrichmentFixture()
  op.assertions = [
    { type: 'status', name: 'same name', code: 200 },
    { type: 'status', name: 'same name', code: 201 }
  ]
  const result = new VitestPlugin().export(collection, { format: 'vitest' })
  const source = (result.data as { files: Record<string, string> }).files['collection.test.ts']
  expect(source.match(/test\("same name"/g)).toHaveLength(2)
  expect(source).toContain('expect(response.status).toBe(200)')
  expect(source).toContain('expect(response.status).toBe(201)')
})

it('runs readable tests with Vitest, skips absent optional values and checks assignments', async () => {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'portman-vitest-')))
  try {
    await fs.symlink(path.resolve('node_modules'), path.join(dir, 'node_modules'), 'dir')
    const { collection, op, http } = enrichmentFixture()
    collection.collection.request = {
      variables: [
        { name: 'baseUrl', value: 'http://example.test' },
        { name: 'id', value: 'wrong' },
        { name: 'token', value: 'abc' }
      ]
    } as any
    collection.collection.config = {
      environments: [{ name: 'test', variables: [{ name: 'id', value: 'a/b' }] }]
    } as any
    http.params![0].value = '{{id}}'
    http.auth = { type: 'bearer', token: '{{token}}' }
    op.assertions = [
      { type: 'status', name: 'status', code: '2xx' },
      { type: 'header', name: 'header', header: 'X-ID', check: { equals: '42' } },
      { type: 'body', name: 'body', path: 'items.*.id', check: { equals: 42 } },
      { type: 'body', name: 'optional', path: 'missing', whenPresent: true, check: { equals: 1 } },
      {
        type: 'json-schema',
        name: 'schema',
        schema: {
          type: 'object',
          required: ['id', 'email'],
          properties: { id: { type: 'integer' }, email: { type: 'string', format: 'email' } }
        }
      }
    ]
    op.variableAssignments = [{ name: 'nextId', source: 'response.body', path: 'id' }]
    collection.collection.items!.push({
      info: { name: 'Second', type: 'http' },
      http: { method: 'GET', url: '{{baseUrl}}/next/{{nextId}}' }
    } as any)
    collection.operations.req_2 = {
      requestId: 'req_2',
      itemPath: [1],
      assertions: [{ type: 'status', name: 'second status', code: 200 }],
      variableAssignments: [],
      scripts: []
    }
    const plugin = new VitestPlugin()
    const result = plugin.export(collection, { format: 'vitest' })
    const output = path.join(dir, 'generated')
    await plugin.artifact.write(result.data, output, { format: 'vitest' })
    const file = path.join(output, 'collection.test.ts')
    const source = await fs.readFile(file, 'utf8')
    expect(source).toContain('response = await fetch(url, {')
    expect(source).toContain('expect(response.ok).toBe(true)')
    expect(source).toContain('let nextId: any')
    expect(source).not.toContain('checkAssertion')
    await fs.appendFile(
      file,
      [
        "import assert from 'node:assert/strict'",
        'let calls = 0',
        'globalThis.fetch = async (url: any, init: any) => {',
        '  const headers = new Headers(init.headers)',
        '  if (calls++ === 0) {',
        "    assert.equal(url.href, 'http://example.test/users/a%2Fb?limit=1')",
        "    assert.equal(headers.get('authorization'), 'Bearer abc')",
        '    assert.equal(init.body, \'{"name":"Alice","id":42}\')',
        '  } else assert.equal(url.href, "http://example.test/next/42")',
        "  return new Response(JSON.stringify({ id: process.env.BAD === 'assignment' ? undefined : 42, email: process.env.BAD === '1' ? 'invalid' : 'alice@example.com', items: [{ id: 42 }] }),",
        "    { status: 200, headers: { 'content-type': 'application/json', 'x-id': '42' } })",
        '}'
      ].join('\n')
    )
    const run = (bad = '') =>
      execFileAsync(
        process.execPath,
        [path.resolve('node_modules/vitest/vitest.mjs'), 'run', file, '--maxWorkers=1'],
        {
          cwd: dir,
          timeout: 25000,
          env: { ...process.env, PORTMAN_VARIABLES: '{}', PORTMAN_ENV: 'test', BAD: bad }
        }
      )
    const success = await run()
    expect(success.stdout).toContain('6 passed')
    expect(success.stdout).toContain('1 skipped')
    await expect(run('1')).rejects.toMatchObject({ stdout: expect.stringContaining('schema') })
    await expect(run('assignment')).rejects.toMatchObject({
      stdout: expect.stringContaining('Assigns nextId')
    })
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
}, 30000)

it('preserves variation names and deduplicates equivalent schemas by operation', () => {
  const { collection, op } = enrichmentFixture()
  op.requestId = 'variation_abc'
  ;(collection.collection.items![0] as any).info.name = 'Update user[Invalid email]'
  op.assertions = [
    { type: 'json-schema', name: 'first', schema: { type: 'object', required: ['id'] } },
    { type: 'json-schema', name: 'second', schema: { required: ['id'], type: 'object' } }
  ]
  const files = (
    new VitestPlugin().export(collection, { format: 'vitest' }).data as {
      files: Record<string, string>
    }
  ).files
  expect(files['collection.test.ts']).toContain('POST Update user[Invalid email]')
  expect(Object.keys(files).filter(name => name.startsWith('schemas/'))).toEqual([
    'schemas/update-user.ts'
  ])
  expect(files['collection.test.ts']).toContain('schema as updateUserSchema')
  expect(files['collection.test.ts']).toContain('const validateUpdateUser =')
})

it.each([
  {
    name: 'serializes assigned objects in headers and strings',
    response: { a: 1 },
    overrides: '{}',
    filtered: false,
    body: '{"ref":{"a":1}}',
    header: '{"a":1}'
  },
  {
    name: 'preserves numeric raw JSON values from overrides',
    response: 42,
    overrides: '{"nextId":"7"}',
    filtered: true,
    body: '{"ref":7}',
    header: '7'
  }
])(
  '$name',
  async scenario => {
    const dir = await fs.realpath(
      await fs.mkdtemp(path.join(os.tmpdir(), 'portman-interpolation-'))
    )
    try {
      await fs.symlink(path.resolve('node_modules'), path.join(dir, 'node_modules'), 'dir')
      const { collection, op, http } = enrichmentFixture()
      collection.collection.request = {
        variables: [{ name: 'baseUrl', value: 'http://example.test' }]
      } as any
      http.url = '{{baseUrl}}/first'
      http.params = []
      http.headers = []
      http.body = undefined
      op.assertions = [{ type: 'status', name: 'first status', code: 200 }]
      op.variableAssignments = [{ name: 'nextId', source: 'response.body', path: 'id' }]
      collection.collection.items!.push({
        info: { name: 'Second', type: 'http' },
        http: {
          method: 'POST',
          url: '{{baseUrl}}/second',
          headers: [
            { name: 'X-Exact', value: '{{nextId}}' },
            { name: 'X-Embedded', value: 'id={{nextId}}' }
          ],
          body: { type: 'json', data: '{"ref": {{nextId}}}' }
        }
      } as any)
      collection.operations.req_2 = {
        requestId: 'req_2',
        itemPath: [1],
        assertions: [{ type: 'status', name: 'second status', code: 200 }],
        variableAssignments: [],
        scripts: []
      }
      const plugin = new VitestPlugin()
      const output = path.join(dir, 'generated')
      await plugin.artifact.write(plugin.export(collection, { format: 'vitest' }).data, output, {
        format: 'vitest'
      })
      const file = path.join(output, 'collection.test.ts')
      await fs.appendFile(
        file,
        [
          "import assert from 'node:assert/strict'",
          'globalThis.fetch = async (url: any, init: any) => {',
          "  if (url.pathname === '/first') return new Response(JSON.stringify({ id: " +
            JSON.stringify(scenario.response) +
            ' }))',
          '  const headers = new Headers(init.headers)',
          '  assert.equal(headers.get("x-exact"), process.env.EXPECT_HEADER)',
          '  assert.equal(headers.get("x-embedded"), "id=" + process.env.EXPECT_HEADER)',
          '  assert.equal(init.body, process.env.EXPECT_BODY)',
          '  return new Response("{}")',
          '}'
        ].join('\n')
      )
      const result = await execFileAsync(
        process.execPath,
        [
          path.resolve('node_modules/vitest/vitest.mjs'),
          'run',
          file,
          '--maxWorkers=1',
          ...(scenario.filtered ? ['-t', 'Second'] : [])
        ],
        {
          cwd: dir,
          timeout: 25000,
          env: {
            ...process.env,
            PORTMAN_VARIABLES: scenario.overrides,
            EXPECT_HEADER: scenario.header,
            EXPECT_BODY: scenario.body
          }
        }
      )
      expect(result.stdout).toContain(scenario.filtered ? '1 passed' : '3 passed')
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  },
  30000
)

it('reports unsupported Postman dynamic variables', () => {
  const { collection, http } = enrichmentFixture()
  http.headers = [{ name: 'X-Name', value: '{{$randomFirstName}}' }]
  const plugin = new VitestPlugin()
  expect(() => plugin.export(collection, { format: 'vitest' })).toThrow(CompatibilityError)
  const result = plugin.export(collection, { format: 'vitest', compatibility: 'warn' })
  expect(result.report.issues).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        capability: 'dynamic-variable',
        message: expect.stringContaining('$randomFirstName')
      })
    ])
  )
})

it('resolves nested assignments, prefixed overrides and dynamic variables in Vitest', async () => {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'portman-variables-')))
  try {
    await fs.symlink(path.resolve('node_modules'), path.join(dir, 'node_modules'), 'dir')
    const { collection, op, http } = enrichmentFixture()
    collection.collection.request = {
      variables: [
        { name: 'baseUrl', value: 'http://example.test' },
        { name: 'USER', value: 'configured' },
        { name: 'nested', value: 'id-{{nextId}}' }
      ]
    } as any
    http.url = '{{baseUrl}}/first'
    http.params = []
    http.body = undefined
    http.auth = { type: 'bearer', token: '{{USER}}' }
    http.headers = [{ name: 'X-Random', value: '{{$randomInt}}' }]
    op.assertions = [{ type: 'status', name: 'first status', code: 200 }]
    op.variableAssignments = [{ name: 'nextId', source: 'response.body', path: 'id' }]
    collection.collection.items!.push({
      info: { name: 'Second', type: 'http' },
      http: { method: 'GET', url: '{{baseUrl}}/next/{{nested}}/{{nextId}}' }
    } as any)
    collection.operations.req_2 = {
      requestId: 'req_2',
      itemPath: [1],
      assertions: [{ type: 'status', name: 'second status', code: 200 }],
      variableAssignments: [],
      scripts: []
    }
    const plugin = new VitestPlugin()
    await plugin.artifact.write(
      plugin.export(collection, { format: 'vitest' }).data,
      path.join(dir, 'generated'),
      { format: 'vitest' }
    )
    const file = path.join(dir, 'generated/collection.test.ts')
    await fs.appendFile(
      file,
      [
        "import assert from 'node:assert/strict'",
        'globalThis.fetch = async (url: any, init: any) => {',
        '  const headers = new Headers(init.headers)',
        "  if (url.pathname === '/first') {",
        "    assert.equal(headers.get('authorization'), 'Bearer ' + process.env.EXPECT_USER)",
        "    assert.match(headers.get('x-random')!, /^\\d+$/)",
        "  } else assert.equal(url.pathname, '/next/id-' + process.env.EXPECT_ID + '/' + process.env.EXPECT_ID)",
        '  return new Response(JSON.stringify({ id: process.env.MISSING ? undefined : 42 }), { status: 200 })',
        '}'
      ].join('\n')
    )
    const run = (filtered: boolean, extra: Record<string, string | undefined> = {}) =>
      execFileAsync(
        process.execPath,
        [
          path.resolve('node_modules/vitest/vitest.mjs'),
          'run',
          file,
          '--maxWorkers=1',
          ...(filtered ? ['-t', 'Second'] : [])
        ],
        {
          cwd: dir,
          timeout: 25000,
          env: {
            ...process.env,
            USER: 'shell-user',
            PORTMAN_USER: 'prefix-user',
            PORTMAN_VARIABLES: '{"USER":"override","nextId":"7"}',
            EXPECT_ID: filtered ? '7' : '42',
            EXPECT_USER: 'override',
            ...extra
          }
        }
      )
    expect((await run(false)).stdout).toContain('3 passed')
    expect((await run(true)).stdout).toContain('1 passed')
    expect(
      (await run(false, { PORTMAN_VARIABLES: '{"nextId":"7"}', EXPECT_USER: 'prefix-user' })).stdout
    ).toContain('3 passed')
    expect(
      (
        await run(false, {
          PORTMAN_VARIABLES: '{"nextId":"7"}',
          PORTMAN_USER: undefined,
          EXPECT_USER: 'configured'
        })
      ).stdout
    ).toContain('3 passed')
    await expect(run(false, { MISSING: '1', EXPECT_ID: '7' })).rejects.toMatchObject({
      stdout: expect.stringContaining('Assigns nextId')
    })
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
}, 30000)
