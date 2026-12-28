import os from 'os'
import path from 'path'
import fs from '../../utils/filesystem'
import { Portman } from '../../Portman'
import { exampleOptionFiles, exampleOptions } from '../../__tests__/testUtils/exampleOptions'
import { requestAt } from '../core/model'
import type { PortmanCollection } from '../core/model'

// Keep the snapshot focused on requests and enrichment intent. Runtime script
// behavior is checked independently by the parity suites.
function snapshotCollection(model: PortmanCollection) {
  const folders = (items: any[] = [], parent: string[] = []): string[] =>
    items.flatMap(item =>
      item.items
        ? [
            [...parent, item.info?.name || 'Folder'].join('/'),
            ...folders(item.items, [...parent, item.info?.name || 'Folder'])
          ]
        : []
    )
  const visit = (items: any[] = [], parent: number[] = []): unknown[] =>
    items.flatMap((item, index) => {
      const location = [...parent, index]
      if (item.items) return visit(item.items, location)
      const op = Object.values(model.operations).find(
        operation => operation.itemPath.join('/') === location.join('/')
      )
      if (!op) throw new Error('Missing operation for snapshot: ' + location.join('/'))
      const request = requestAt(model.collection, location)
      return [
        {
          name: item.info?.name,
          source: op.source,
          http: request.http,
          assertions: op.assertions,
          assignments: op.variableAssignments,
          scripts: op.scripts.map(script => ({
            runtime: script.runtime,
            phase: script.phase,
            prepend: script.prepend,
            overwrite: script.overwrite
          })),
          runtimeAuth: op.runtimeAuth,
          disableAuth: op.disableAuth
        }
      ]
    })
  return {
    name: model.metadata.name,
    defaults: model.collection.request,
    folders: folders(model.collection.items),
    requests: visit(model.collection.items)
  }
}

describe('OpenCollection normalized example snapshots', () => {
  // OpenAPI 3.2 is supported by the OpenCollection pipeline only.
  it.each([...exampleOptionFiles, 'examples/openapi-3.2/portman-cli-options.json'])(
    '%s',
    async file => {
      const options = exampleOptions(file)
      const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-next-snapshot-'))
      const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
      try {
        if (options.portmanConfigFile) {
          const text = await fs.readFile(options.portmanConfigFile, 'utf8')
          const local = text
            .split('https://raw.githubusercontent.com/apideck-libraries/portman/main/')
            .join('./')
          if (local !== text) {
            options.portmanConfigFile = path.join(
              temp,
              'config' + path.extname(options.portmanConfigFile)
            )
            await fs.writeFile(options.portmanConfigFile, local)
          }
        }
        const portman = new Portman({
          ...options,
          oaLocal: options.local || '',
          oaUrl: options.url || '',
          portmanConfigPath:
            options.portmanConfigFile || path.resolve('portman-config.default.json'),
          postmanConfigPath:
            options.postmanConfigFile || path.resolve('postman-config.default.json'),
          output: path.join(temp, 'collection.json'),
          format: 'postman',
          runNewman: false,
          syncPostman: false,
          includeTests: options.includeTests !== false,
          warn: true
        })
        await portman.runOpenCollection()
        const model = portman.getPortmanCollection()
        expect(model).toBeDefined()
        expect(Object.keys(model!.operations).length).toBeGreaterThan(0)
        expect(snapshotCollection(model!)).toMatchSnapshot()
      } finally {
        log.mockRestore()
        warn.mockRestore()
        await fs.remove(temp)
      }
    },
    120000
  )
})

const document = {
  openapi: '3.0.3',
  info: { title: 'Snapshot API', version: '1' },
  servers: [{ url: 'https://api.example.com' }],
  components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } } },
  security: [{ bearer: [] }],
  paths: {
    '/users/{id}': {
      get: {
        operationId: 'getUser',
        summary: 'Get user',
        tags: ['Users'],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', example: '42' } }
        ],
        responses: {
          '200': {
            description: 'OK',
            headers: { 'X-Id': { required: true, schema: { type: 'string' } } },
            content: {
              'application/json': {
                schema: { type: 'object', properties: { id: { type: 'integer' } } }
              }
            }
          }
        }
      }
    }
  }
}

const configurations = {
  authentication: {
    overwrites: [
      {
        openApiOperationId: 'getUser',
        overwriteRequestSecurity: { bearer: { token: '{{customToken}}' } }
      }
    ]
  },
  overwrites: {
    overwrites: [
      {
        openApiOperationId: 'getUser',
        overwriteRequestPathVariables: [{ key: 'id', value: '99' }],
        overwriteRequestHeaders: [{ key: 'X-Trace', value: 'trace' }]
      }
    ]
  },
  variables: {
    assignVariables: [
      {
        openApiOperationId: 'getUser',
        collectionVariables: [
          { name: 'userId', responseBodyProp: 'id' },
          { name: 'trace', responseHeaderProp: 'X-Id' }
        ]
      }
    ]
  },
  checks: {
    tests: {
      contractTests: [
        {
          openApiOperationId: 'getUser',
          statusSuccess: { enabled: true },
          headersPresent: { enabled: true }
        }
      ],
      contentTests: [
        { openApiOperationId: 'getUser', responseBodyTests: [{ key: 'id', value: 42 }] }
      ]
    }
  },
  flows: {
    tests: {
      variationTests: [
        {
          openApiOperationId: 'getUser',
          variations: [
            { name: 'missing', tests: { contractTests: [{ statusSuccess: { enabled: true } }] } }
          ]
        }
      ],
      integrationTests: [
        {
          name: 'Flow',
          operations: [
            {
              openApiOperationId: 'getUser',
              variations: [
                { name: 'step', tests: { contractTests: [{ statusSuccess: { enabled: true } }] } }
              ]
            }
          ]
        }
      ]
    }
  }
}

describe('OpenCollection normalized feature snapshots', () => {
  it.each(Object.entries(configurations))('%s', (name, config) => {
    const portman = new Portman()
    portman.loadOpenApi(document as Parameters<Portman['loadOpenApi']>[0])
    portman.convert()
    const model = portman.enrich(config as Parameters<Portman['enrich']>[0])
    expect(Object.keys(model.operations).length).toBeGreaterThan(0)
    const exported = portman.export({ format: 'postman' }).data as any
    // Collection IDs are generated by the Postman plugin and are not stable.
    const { _postman_id, ...info } = exported.info
    expect({ model: snapshotCollection(model), postman: { ...exported, info } }).toMatchSnapshot(
      name
    )
  })
})
