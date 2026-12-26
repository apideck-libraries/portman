import { Portman } from '../../Portman'
import { requestAt } from '../core/model'
import type { OpenApiDocument } from '../core/model'

jest.setTimeout(30000)

const document: OpenApiDocument = {
  openapi: '3.1.0',
  info: { title: 'Converter warnings', version: '1' },
  servers: [{ url: 'https://api.example.com' }],
  paths: {
    '/users': {
      post: {
        operationId: 'createUser',
        summary: 'Create user',
        tags: ['Users', 'Admin'],
        deprecated: true,
        requestBody: {
          content: {
            'application/json': {
              example: { name: 'Alice' },
              schema: { type: 'object', properties: { name: { type: 'string' } } }
            },
            'application/x-www-form-urlencoded': {
              schema: { type: 'object', properties: { name: { type: 'string' } } }
            }
          }
        },
        responses: { '200': { description: 'OK' } }
      }
    }
  },
  webhooks: {
    userCreated: {
      post: { responses: { '200': { description: 'OK' } } }
    }
  }
}

const unsupportedOptions: [string, unknown][] = [
  ['requestNameSource', 'URL'],
  ['indentCharacter', 'Tab'],
  ['nestedFolderHierarchy', true],
  ['schemaFaker', false],
  ['stackLimit', 20],
  ['includeAuthInfoInExample', false],
  ['includeWebhooks', true],
  ['includeDeprecated', false],
  ['alwaysInheritAuthentication', true],
  ['preferredRequestBodyType', 'form-data'],
  ['collapseFolders', false],
  ['optimizeConversion', false]
]

function requests(portman: Portman): unknown[] {
  const collection = portman.getOpenCollection()!
  const model = portman.getPortmanCollection()!
  return Object.values(model.operations).map(op => requestAt(collection, op.itemPath).http)
}

function convert(options: Record<string, unknown> = {}): Portman {
  const portman = new Portman()
  portman.loadOpenApi(document)
  portman.convert(options)
  portman.enrich({})
  return portman
}

describe('unsupported converter options', () => {
  const baseline = requests(convert())

  it.each(unsupportedOptions)('%s warns and leaves requests unchanged', (name, value) => {
    const portman = convert({ [name]: value })
    const expected = {
      severity: 'warning',
      capability: 'converter-option',
      message: 'Unsupported converter option: ' + name
    }
    expect(portman.getPortmanCollection()?.metadata.issues).toEqual([expected])
    for (const format of ['postman', 'opencollection']) {
      const result = portman.export({ format })
      expect(result.report.issues).toEqual([expected])
      expect(result.report.omittedAssertions).toEqual([])
    }
    expect(requests(portman)).toEqual(baseline)
  })

  it('warns and uses examples for unsupported resolution modes', () => {
    const portman = convert({ parametersResolution: 'Fallback' })
    expect(portman.export({ format: 'postman' }).report.issues).toEqual([
      expect.objectContaining({ severity: 'warning', capability: 'converter-option' })
    ])
    expect(requests(portman)).toEqual(baseline)
  })

  it('reports each unsupported option and an invalid folder strategy separately', () => {
    const portman = convert({
      schemaFaker: false,
      nestedFolderHierarchy: true,
      folderStrategy: 'Unknown',
      futureOption: true
    })
    expect(portman.export({ format: 'postman' }).report.issues).toEqual(
      ['schemaFaker', 'nestedFolderHierarchy', 'folderStrategy', 'futureOption'].map(name => ({
        severity: 'warning',
        capability: 'converter-option',
        message: 'Unsupported converter option: ' + name
      }))
    )
  })
})
