import os from 'os'
import path from 'path'
import fs from '../../utils/filesystem'
import { Portman } from '../../Portman'
import { validate } from '../../utils/PortmanConfig.validator'

const spec = {
  openapi: '3.0.3',
  info: { title: 'Integration requests', version: '1' },
  servers: [{ url: 'https://example.com' }],
  paths: {
    '/items': {
      post: {
        operationId: 'createItem',
        requestBody: {
          content: {
            'application/json': { schema: { type: 'object' }, example: { name: 'Alice' } },
            'text/plain': { schema: { type: 'string' }, example: 'Alice' }
          }
        },
        responses: { '200': { description: 'OK' } }
      }
    }
  }
}

const config = {
  version: 1,
  tests: {
    integrationTests: [
      {
        name: 'Flow',
        operations: [
          {
            openApiOperationId: 'createItem',
            openApiRequest: 'text/plain',
            variations: [
              { name: 'Inherited', tests: {} },
              { name: 'Override', openApiRequest: 'application/json', tests: {} }
            ]
          }
        ]
      }
    ]
  }
}

it('accepts operation request media defaults and applies variation overrides in both pipelines', async () => {
  expect(validate(config)._tag).toBe('Right')
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-integration-request-'))
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
  try {
    const local = path.join(dir, 'spec.json')
    const configPath = path.join(dir, 'config.json')
    await fs.writeJson(local, spec)
    await fs.writeJson(configPath, config)
    const mediaTypes = (collection: any): Record<string, string> => {
      const result: Record<string, string> = {}
      const visit = (items: any[]): void => {
        for (const item of items) {
          if (item.item) visit(item.item)
          else if (['Inherited', 'Override'].includes(item.name)) {
            result[item.name] = item.request.header.find(
              (header: any) => header.key.toLowerCase() === 'content-type'
            )?.value
          }
        }
      }
      visit(collection.item)
      return result
    }
    for (const method of ['run', 'runOpenCollection'] as const) {
      const output = path.join(dir, method + '.json')
      const portman = new Portman({
        oaLocal: local,
        portmanConfigPath: configPath,
        output,
        runNewman: false,
        syncPostman: false,
        includeTests: true
      })
      await portman[method]()
      expect(mediaTypes(await fs.readJson(output))).toEqual({
        Inherited: 'text/plain',
        Override: 'application/json'
      })
    }
  } finally {
    log.mockRestore()
    await fs.remove(dir)
  }
}, 30_000)
