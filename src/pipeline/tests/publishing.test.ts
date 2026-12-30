import os from 'os'
import path from 'path'
import fs from '../../utils/filesystem'
import { Portman } from '../../Portman'

it('syncs the generated Postman collection directly', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-publishing-'))
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
  try {
    const spec = path.join(dir, 'spec.json')
    const config = path.join(dir, 'config.json')
    const output = path.join(dir, 'collection.json')
    await fs.writeJson(spec, {
      openapi: '3.0.3',
      info: { title: 'Publishing', version: '1' },
      servers: [{ url: 'https://example.com' }],
      paths: { '/ping': { get: { responses: { '200': { description: 'OK' } } } } }
    })
    await fs.writeJson(config, {})
    const portman = new Portman({
      oaLocal: spec,
      portmanConfigPath: config,
      output,
      syncPostman: true,
      runNewman: false
    })
    const sync = jest.spyOn(portman, 'syncCollectionToPostman').mockImplementation(async () => {
      expect(portman.collectionFile).toBe(output)
      expect(portman.portmanCollection.info?.name).toBe('Publishing')
    })
    await portman.runOpenCollection()
    expect(sync).toHaveBeenCalledTimes(1)
    expect(portman.collectionFile).toBe(output)
  } finally {
    log.mockRestore()
    await fs.remove(dir)
  }
})
