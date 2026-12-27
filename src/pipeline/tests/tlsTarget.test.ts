import os from 'os'
import path from 'path'
import fs from '../../utils/filesystem'
import { Portman } from '../../Portman'
import * as tlsCheck from '../../application/tls/checkTls'

it('selects the same TLS target in legacy and OpenCollection runs', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-tls-target-'))
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
  const check = jest.spyOn(tlsCheck, 'checkTls').mockResolvedValue({ status: 'ready' })
  try {
    const spec = path.join(dir, 'api.json')
    const config = path.join(dir, 'config.json')
    await fs.outputJson(spec, {
      openapi: '3.0.3',
      info: { title: 'TLS target', version: '1' },
      servers: [
        { url: 'https://{region}.example.com:8443/v1', variables: { region: { default: 'eu' } } }
      ],
      paths: { '/ping': { get: { responses: { '200': { description: 'OK' } } } } }
    })
    await fs.outputJson(config, {})
    for (const baseUrl of [undefined, 'https://override.example.com/v2']) {
      for (const pipeline of ['legacy', 'opencollection'] as const) {
        check.mockClear()
        const portman = new Portman({
          oaLocal: spec,
          portmanConfigPath: config,
          output: path.join(dir, pipeline + '.json'),
          baseUrl,
          checkTls: true,
          includeTests: false
        })
        if (pipeline === 'legacy') await portman.run()
        else await portman.runOpenCollection()
        expect(check).toHaveBeenCalledTimes(1)
        expect(check).toHaveBeenCalledWith(
          baseUrl
            ? { host: 'override.example.com', port: 443 }
            : { host: 'eu.example.com', port: 8443 }
        )
      }
    }
  } finally {
    check.mockRestore()
    log.mockRestore()
    await fs.remove(dir)
  }
}, 60000)

it.each([
  [{ servers: [{ url: 'http://example.com' }] }, 'does not use https'],
  [{}, 'no base URL']
])('reports why TLS checks are skipped for %s', async (servers, reason) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-tls-skip-'))
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
  const check = jest.spyOn(tlsCheck, 'checkTls').mockResolvedValue({ status: 'ready' })
  try {
    const spec = path.join(dir, 'api.json')
    const config = path.join(dir, 'config.json')
    await fs.outputJson(spec, {
      openapi: '3.0.3',
      info: { title: 'TLS skip', version: '1' },
      ...servers,
      paths: { '/ping': { get: { responses: { '200': { description: 'OK' } } } } }
    })
    await fs.outputJson(config, {})
    await new Portman({
      oaLocal: spec,
      portmanConfigPath: config,
      output: path.join(dir, 'collection.json'),
      checkTls: true
    }).runOpenCollection()
    expect(check).not.toHaveBeenCalled()
    expect(log.mock.calls.flat().join(' ')).toContain(reason)
  } finally {
    check.mockRestore()
    log.mockRestore()
    await fs.remove(dir)
  }
})
