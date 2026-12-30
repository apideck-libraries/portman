import { Request as RequestFromPostman } from 'postman-collection'
import path from 'path'
import os from 'os'
import fs from '../../utils/filesystem'
import { Portman } from '../../Portman'
import { createBehaviorRunner } from '../../__tests__/testUtils/postmanBehavior'
import type { BehaviorResponse } from '../../__tests__/testUtils/postmanBehavior'
import type {
  ContractTestConfig,
  PortmanConfig,
  ResponseBodyTest,
  ResponseHeaderTest
} from '../../types'

const contentBehaviors = [
  { name: 'Exists', check: {}, assertion: 'present|exists' },
  { name: 'Absent', check: { notExist: true }, assertion: 'not exists', absent: true },
  { name: 'Equals', check: { value: 'Alice' }, assertion: 'matches' },
  { name: 'Contains', check: { contains: 'Ali' }, assertion: 'contains' },
  { name: 'OneOf', check: { oneOf: ['Alice', 'Carol'] }, assertion: 'matching one of' },
  { name: 'Length', check: { length: 5 }, assertion: 'has a length' },
  { name: 'MinLength', check: { minLength: 3 }, assertion: 'minimum length' },
  { name: 'MaxLength', check: { maxLength: 5 }, assertion: 'maximum length' },
  { name: 'Custom', check: { assert: "to.equal('Alice')" }, assertion: 'to.equal' }
]

const cases: {
  id: string
  contract?: ContractTestConfig
  body?: ResponseBodyTest[]
  header?: ResponseHeaderTest[]
  assertion?: string
}[] = [
  { id: 'statusSuccess', contract: { statusSuccess: { enabled: true } } },
  { id: 'statusCode', contract: { statusCode: { enabled: true } } },
  { id: 'responseTime', contract: { responseTime: { enabled: true, maxMs: 100 } } },
  { id: 'contentType', contract: { contentType: { enabled: true } } },
  { id: 'jsonBody', contract: { jsonBody: { enabled: true } } },
  { id: 'schemaValidation', contract: { schemaValidation: { enabled: true } } },
  { id: 'headersPresent', contract: { headersPresent: { enabled: true } } },
  { id: 'emptyBody', contract: { openApiResponse: '204', jsonBody: { enabled: true } } },
  ...contentBehaviors.flatMap(({ name, check, assertion, absent }) => [
    { id: 'body' + name, body: [{ key: absent ? 'debug' : 'name', ...check }], assertion },
    { id: 'header' + name, header: [{ key: absent ? 'X-Debug' : 'X-Name', ...check }], assertion }
  ])
]

const responses: BehaviorResponse[] = [
  {
    code: 200,
    body: '{"id":42,"name":"Alice"}',
    headers: [
      { key: 'Content-Type', value: 'application/json' },
      { key: 'X-Id', value: 'abc' },
      { key: 'X-Name', value: 'Alice' }
    ],
    responseTime: 20
  },
  {
    code: 500,
    body: '{"id":"bad","name":"Bo","debug":true}',
    headers: [
      { key: 'Content-Type', value: 'text/plain' },
      { key: 'X-Name', value: 'Bo' },
      { key: 'X-Debug', value: 'true' }
    ],
    responseTime: 500
  },
  { code: 204, body: '', headers: [], responseTime: 1 },
  {
    code: 502,
    body: '<html>Bad gateway</html>',
    headers: [{ key: 'Content-Type', value: 'text/html' }],
    responseTime: 50
  },
  {
    code: 200,
    body: '{"id":42,"name":"Long name"}',
    headers: [
      { key: 'Content-Type', value: 'application/json' },
      { key: 'X-Id', value: 'abc' },
      { key: 'X-Name', value: 'Long name' }
    ],
    responseTime: 20
  }
]

const spec = {
  openapi: '3.0.3',
  info: { title: 'Function parity', version: '1' },
  servers: [{ url: 'https://example.com' }],
  paths: Object.fromEntries(
    [
      ...cases.map(c => c.id),
      'assignments',
      'overwrites',
      'fixedFirst',
      'fixedSecond',
      'overwritePath',
      'variationBase',
      'integrationBase',
      'fuzzBase',
      'extended'
    ].map(id => [
      '/' + id + (id === 'overwritePath' ? '/{id}' : ''),
      {
        post: {
          operationId: id,
          summary: id,
          parameters: [
            ...(id === 'overwritePath'
              ? [
                  {
                    name: 'id',
                    in: 'path',
                    required: true,
                    schema: { type: 'string', example: '42' }
                  }
                ]
              : []),
            {
              name: 'limit',
              in: 'query',
              required: true,
              schema: { type: 'string', example: '1' }
            },
            {
              name: 'X-Test',
              in: 'header',
              required: true,
              schema: { type: 'string', example: 'old' }
            }
          ],
          requestBody: {
            content: {
              'application/json': {
                example: { name: 'Alice' },
                schema: { type: 'object', properties: { name: { type: 'string' } } }
              }
            }
          },
          responses: {
            '200': {
              description: 'OK',
              headers: { 'X-Id': { required: true, schema: { type: 'string' } } },
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['id', 'name'],
                    properties: { id: { type: 'integer' }, name: { type: 'string' } }
                  }
                }
              }
            },
            '204': { description: 'No content' }
          }
        }
      }
    ])
  )
}

const config: PortmanConfig = {
  globals: {
    collectionVariables: { auditValue: 'initial' },
    collectionPreRequestScripts: ['pm.collectionVariables.set("globalPre", "ready");'],
    collectionTestScripts: ['pm.test("global check", () => pm.expect(1).to.equal(1));']
  },
  operationPreRequestScripts: [
    {
      openApiOperationId: 'extended',
      scripts: ['pm.collectionVariables.set("localPre", "ready");']
    }
  ],
  tests: {
    extendTests: [
      {
        openApiOperationId: 'extended',
        tests: ['pm.test("extended check", () => pm.expect(2).to.equal(2));']
      }
    ],
    contractTests: cases
      .filter(c => c.contract)
      .map(c => ({ openApiOperationId: c.id, ...c.contract })),
    contentTests: cases
      .filter(c => c.body || c.header)
      .map(c => ({
        openApiOperationId: c.id,
        responseBodyTests: c.body,
        responseHeaderTests: c.header
      })),
    variationTests: [
      {
        openApiOperationId: 'variationBase',
        variations: [
          {
            name: 'changed',
            overwrites: [{ overwriteRequestBody: [{ key: 'name', value: 'Bob' }] }],
            tests: { contractTests: [{ statusSuccess: { enabled: true } }] }
          }
        ]
      },
      {
        openApiOperationId: 'fuzzBase',
        variations: [
          {
            name: 'invalid',
            fuzzing: [{ requestHeaders: [{ requiredFields: { enabled: true } }] }],
            tests: { contractTests: [{ statusSuccess: { enabled: true } }] }
          }
        ]
      }
    ],
    integrationTests: [
      {
        name: 'Flow',
        operations: [
          {
            openApiOperationId: 'integrationBase',
            variations: [
              { name: 'step', tests: { contractTests: [{ statusSuccess: { enabled: true } }] } }
            ]
          }
        ]
      }
    ]
  },
  assignVariables: [
    {
      openApiOperationIds: ['fixedFirst', 'fixedSecond'],
      collectionVariables: [{ value: 'constant' }]
    },
    {
      openApiOperationId: 'assignments',
      collectionVariables: [
        { name: 'savedId', responseBodyProp: 'id' },
        { name: 'savedHeader', responseHeaderProp: 'X-Id' },
        { name: 'savedName', requestBodyProp: 'name' },
        { name: 'fixed', value: 'constant' }
      ]
    }
  ],
  overwrites: [
    {
      openApiOperationId: 'overwritePath',
      overwriteRequestPathVariables: [{ key: 'id', value: '99' }]
    },
    {
      openApiOperationId: 'overwrites',
      overwriteRequestHeaders: [{ key: 'X-Test', value: 'new' }],
      overwriteRequestQueryParams: [{ key: 'limit', value: '2' }],
      overwriteRequestBody: [{ key: 'name', value: 'Bob' }],
      overwriteRequestBaseUrl: { value: 'https://other.example.com' },
      overwriteRequestSecurity: { bearer: { token: 'secret' } }
    }
  ]
}

function requests(collection: any): Record<string, any> {
  const result: Record<string, any> = {}
  const visit = (items: any[]): void => {
    for (const item of items || []) {
      if (item.item) visit(item.item)
      else if (item.request) result[item.name] = item
    }
  }
  visit(collection.item)
  return result
}

let legacyCollection: any
let nextCollection: any
let legacy: Record<string, any>
let next: Record<string, any>
let runner: Awaited<ReturnType<typeof createBehaviorRunner>>
let directory: string

beforeAll(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-function-parity-'))
  await fs.writeJson(path.join(directory, 'spec.json'), spec)
  await fs.writeJson(path.join(directory, 'config.json'), config)
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  try {
    const run = async (method: 'run' | 'runOpenCollection') => {
      const output = path.join(directory, method + '.json')
      const portman = new Portman({
        oaLocal: path.join(directory, 'spec.json'),
        portmanConfigPath: path.join(directory, 'config.json'),
        portmanConfigFile: path.join(directory, 'config.json'),
        postmanConfigPath: path.resolve('postman-config.default.json'),
        output,
        runNewman: false,
        syncPostman: false,
        includeTests: true
      })
      try {
        await portman[method]()
        return await fs.readJson(output)
      } finally {
        if (portman.portmanTmpRoot) await fs.remove(portman.portmanTmpRoot)
      }
    }
    legacyCollection = await run('run')
    nextCollection = await run('runOpenCollection')
    legacy = requests(legacyCollection)
    next = requests(nextCollection)
    runner = await createBehaviorRunner()
  } finally {
    log.mockRestore()
    warn.mockRestore()
  }
}, 120000)

afterAll(async () => {
  runner?.dispose()
  if (directory) await fs.remove(directory)
})

it.each(cases)(
  'compares $id on valid, invalid, empty and HTML responses',
  async ({ id, assertion }) => {
    expect(legacy[id]).toBeDefined()
    expect(next[id]).toBeDefined()
    const outcomes: boolean[] = []
    for (const response of responses) {
      const old = await runner.run(legacy[id].event || [], legacy[id].request, response)
      const current = await runner.run(next[id].event || [], next[id].request, response)
      expect(old.error).toBeUndefined()
      expect(current.error).toBeUndefined()
      if (id === 'bodyAbsent' && !response.body.startsWith('{')) {
        expect(old.assertions).toEqual([
          {
            name: "[POST]::/bodyAbsent - Content check if 'debug' not exists",
            passed: true,
            skipped: false
          }
        ])
        expect(current.assertions).toEqual([{ ...old.assertions[0], passed: false }])
      } else {
        expect(current.assertions).toEqual(old.assertions)
      }
      expect(current.assertions.length).toBeGreaterThan(0)
      outcomes.push(
        ...current.assertions
          .filter(result => !assertion || new RegExp(assertion).test(result.name))
          .map(result => result.passed)
      )
    }
    expect(outcomes).toEqual(expect.arrayContaining([true, false]))
  },
  60000
)

it('compares variable sources and values on valid and invalid responses', async () => {
  for (const response of responses) {
    const old = await runner.run(
      legacy.assignments.event || [],
      legacy.assignments.request,
      response
    )
    const current = await runner.run(
      next.assignments.event || [],
      next.assignments.request,
      response
    )
    expect(old.error).toBeUndefined()
    expect(current.error).toBeUndefined()
    expect(current.variables).toEqual(old.variables)
  }
}, 60000)

it('compares overwritten request values and authentication', () => {
  const normalize = (item: any) => ({
    method: item.request.method,
    url: new RequestFromPostman(item.request).url.toString(),
    headers: (item.request.header || [])
      .filter((header: any) => !header.disabled)
      .map((header: any) => [header.key.toLowerCase(), header.value])
      .sort(),
    body: item.request.body?.raw ? JSON.parse(item.request.body.raw) : null,
    auth: item.request.auth && {
      type: item.request.auth.type,
      values: Object.fromEntries(
        (item.request.auth[item.request.auth.type] || []).map((attribute: any) => [
          attribute.key,
          attribute.value
        ])
      )
    }
  })
  expect(normalize(next.overwrites)).toEqual(normalize(legacy.overwrites))
})

it('compares automatically named fixed variables across multiple operations', async () => {
  for (const id of ['fixedFirst', 'fixedSecond']) {
    const old = await runner.run(legacy[id].event || [], legacy[id].request, responses[0])
    const current = await runner.run(next[id].event || [], next[id].request, responses[0])
    expect(current.error).toBeUndefined()
    expect(current.variables).toEqual(old.variables)
  }
}, 60000)

it('compares path variable overwrites', () => {
  const values = (item: any) => (item.request.url.variable || []).map((v: any) => [v.key, v.value])
  expect(values(next.overwritePath)).toEqual(values(legacy.overwritePath))
})

it.each(['variationBase[changed]', 'step'])(
  'compares generated flow request %s',
  async name => {
    expect(legacy[name]).toBeDefined()
    expect(next[name]).toBeDefined()
    expect(next[name].request.body?.raw && JSON.parse(next[name].request.body.raw)).toEqual(
      legacy[name].request.body?.raw && JSON.parse(legacy[name].request.body.raw)
    )
    for (const response of responses) {
      const old = await runner.run(legacy[name].event || [], legacy[name].request, response)
      const current = await runner.run(next[name].event || [], next[name].request, response)
      expect(current.error).toEqual(old.error)
      expect(current.assertions).toEqual(old.assertions)
    }
  },
  60000
)

it('compares fuzzed request values', () => {
  const values = (items: Record<string, any>) =>
    Object.values(items)
      .filter(item => item.name.includes('fuzzBase['))
      .map(item => ({
        name: item.name,
        headers: (item.request.header || [])
          .filter((header: any) => !header.disabled)
          .map((header: any) => [header.key.toLowerCase(), header.value])
          .sort()
      }))
  expect(values(next)).toEqual(values(legacy))
  expect(values(next).length).toBeGreaterThan(0)
})

it('compares collection variables and collection scripts', async () => {
  const variable = (collection: any) =>
    collection.variable.find((v: any) => v.key === 'auditValue')?.value
  expect(variable(nextCollection)).toBe(variable(legacyCollection))
  const request = legacy.extended.request
  const old = await runner.run(legacyCollection.event || [], request, responses[0])
  const current = await runner.run(nextCollection.event || [], request, responses[0])
  expect(current.error).toEqual(old.error)
  expect(current.variables).toEqual(old.variables)
  expect(current.assertions).toEqual(old.assertions)
  expect(current.assertions.length).toBeGreaterThan(0)
})

it('compares operation pre-request and extended test scripts', async () => {
  const old = await runner.run(legacy.extended.event || [], legacy.extended.request, responses[0])
  const current = await runner.run(next.extended.event || [], next.extended.request, responses[0])
  expect(current.error).toEqual(old.error)
  expect(current.variables).toEqual(old.variables)
  expect(current.assertions).toEqual(old.assertions)
  expect(current.assertions.length).toBeGreaterThan(0)
})

it.each(['variationBase[changed]', 'step'])('compares folder paths for %s', name => {
  const folderPath = (collection: any): string[] | undefined => {
    const visit = (items: any[], parent: string[]): string[] | undefined => {
      for (const item of items || []) {
        if (item.item) {
          const found = visit(item.item, [...parent, item.name])
          if (found) return found
        } else if (item.name === name) return parent
      }
      return undefined
    }
    return visit(collection.item, [])
  }
  expect(folderPath(nextCollection)).toEqual(folderPath(legacyCollection))
})
