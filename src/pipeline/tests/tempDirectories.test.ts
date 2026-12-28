import os from 'os'
import path from 'path'
import fs from '../../utils/filesystem'
import { Portman } from '../../Portman'

it.each(['legacy', 'opencollection'] as const)(
  'keeps %s artifacts in a per-run system temp directory',
  async pipeline => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-temp-test-'))
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
    const portman = new Portman({
      oaLocal: path.join(root, 'api.json'),
      portmanConfigPath: path.join(root, 'config.json'),
      includeTests: false
    })
    try {
      await fs.outputJson(path.join(root, 'api.json'), {
        openapi: '3.0.3',
        info: { title: 'Temporary API', version: '1' },
        paths: { '/ping': { get: { responses: { '200': { description: 'OK' } } } } }
      })
      await fs.outputJson(path.join(root, 'config.json'), {})
      if (pipeline === 'legacy') await portman.run()
      else await portman.runOpenCollection()
      expect(portman.portmanTmpRoot.startsWith(os.tmpdir())).toBe(true)
      expect(path.dirname(portman.collectionFile)).toBe(
        path.join(portman.portmanTmpRoot, 'converted')
      )
      expect(await fs.pathExists(portman.collectionFile)).toBe(true)
      expect(await fs.pathExists(path.join(portman.portmanTmpRoot, 'working'))).toBe(false)
    } finally {
      if (portman.portmanTmpRoot) await fs.remove(portman.portmanTmpRoot)
      log.mockRestore()
      await fs.remove(root)
    }
  },
  60000
)
