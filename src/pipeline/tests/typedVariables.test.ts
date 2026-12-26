import fs from '../../utils/filesystem'
import os from 'os'
import path from 'path'
import { Portman } from '../../Portman'
import { createBehaviorRunner } from '../../__tests__/testUtils/postmanBehavior'

it('preserves collection variable types in Postman exports like legacy', async () => {
  const spec = {
    openapi: '3.0.3',
    info: { title: 'Typed variables', version: '1' },
    paths: {
      '/ping': { get: { operationId: 'ping', responses: { '200': { description: 'OK' } } } }
    }
  }
  const globals = {
    collectionVariables: { newMonetaryAmount: 150000, zero: 0, enabled: false, label: '150000' }
  }
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-typed-'))
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
  const runner = await createBehaviorRunner()
  try {
    await fs.writeJson(path.join(dir, 'spec.json'), spec)
    await fs.writeJson(path.join(dir, 'config.json'), { globals })
    const legacy = new Portman({
      oaLocal: path.join(dir, 'spec.json'),
      portmanConfigPath: path.join(dir, 'config.json'),
      postmanConfigPath: path.resolve('postman-config.default.json'),
      output: path.join(dir, 'legacy.json'),
      runNewman: false,
      syncPostman: false,
      includeTests: false
    })
    await legacy.run()
    const old = await fs.readJson(path.join(dir, 'legacy.json'))
    const portman = new Portman()
    portman.loadOpenApi(spec as any)
    portman.convert()
    portman.enrich({ globals })
    const next = portman.export({ format: 'postman' }).data as any
    const select = (variables: any[]) =>
      Object.fromEntries(
        variables
          .filter(v => Object.prototype.hasOwnProperty.call(globals.collectionVariables, v.key))
          .map(v => [v.key, { value: v.value, type: v.type }])
      )
    expect(select(next.variable)).toEqual(select(old.variable))
    expect(select(next.variable).newMonetaryAmount).toEqual({ value: 150000, type: 'number' })
    const variables = Object.fromEntries(next.variable.map((v: any) => [v.key, v.value]))
    const result = await runner.run(
      [
        {
          listen: 'test',
          script: {
            exec: 'pm.test("number", () => pm.expect(pm.collectionVariables.get("newMonetaryAmount")).to.be.a("number"));'
          }
        }
      ],
      { method: 'GET', url: 'https://example.com' },
      {
        code: 200,
        body: '{}',
        headers: [],
        responseTime: 1
      },
      { variables }
    )
    expect(result.error).toBeUndefined()
    expect(result.assertions).toEqual([{ name: 'number', passed: true, skipped: false }])
  } finally {
    runner.dispose()
    log.mockRestore()
    await fs.remove(dir)
  }
}, 120000)
