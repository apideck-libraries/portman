import os from 'os'
import path from 'path'
import fs from '../../utils/filesystem'
import { Portman } from '../../Portman'
import { CollectionPipeline } from '../pipeline'
import type { OutputPlugin } from '../core/model'

it('provides format-specific artifact extensions', () => {
  const pipeline = new CollectionPipeline()
  expect(pipeline.outputArtifact('postman').extension({ format: 'postman' })).toBe('.json')
  expect(pipeline.outputArtifact('http').extension({ format: 'http' })).toBe('.http')
  expect(pipeline.outputArtifact('bruno').extension({ format: 'bruno' })).toBe('')
  expect(pipeline.outputArtifact('opencollection').extension({ format: 'opencollection' })).toBe(
    '.yml'
  )
  expect(
    pipeline.outputArtifact('opencollection').extension({
      format: 'opencollection',
      layout: 'directory'
    })
  ).toBe('')
})

it('lets custom plugins write their own artifacts', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-artifact-'))
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
  try {
    const plugin: OutputPlugin = {
      export: () => ({ data: 'custom content', report: { issues: [], omittedAssertions: [] } }),
      artifact: {
        extension: () => '.txt',
        write: async (data, destination) => fs.outputFile(destination, String(data))
      }
    }
    const pipeline = new CollectionPipeline()
    pipeline.registerOutputPlugin('custom', plugin)
    expect(pipeline.outputArtifact('custom').extension({ format: 'custom' })).toBe('.txt')
    const spec = path.join(dir, 'spec.json')
    const config = path.join(dir, 'config.json')
    const output = path.join(dir, 'output.txt')
    await fs.writeJson(spec, {
      openapi: '3.0.3',
      info: { title: 'Artifacts', version: '1' },
      paths: { '/ping': { get: { responses: { '200': { description: 'OK' } } } } }
    })
    await fs.writeJson(config, {})
    const portman = new Portman({
      oaLocal: spec,
      portmanConfigPath: config,
      output,
      format: 'custom',
      runNewman: false,
      syncPostman: false
    })
    portman.registerOutputPlugin('custom', plugin)
    await portman.runOpenCollection()
    expect(await fs.readFile(output, 'utf8')).toBe('custom content')
  } finally {
    log.mockRestore()
    await fs.remove(dir)
  }
})
