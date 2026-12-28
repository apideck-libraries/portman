import os from 'os'
import path from 'path'
import { readFileSync, readdirSync } from 'fs'
import { parse } from 'yaml'
import fs from '../../utils/filesystem'
import { Portman } from '../../Portman'
import type { BrunoArtifact } from '../generators/bruno'

it('converts the Scalar Galaxy 3.2 example with QUERY and COPY', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-scalar-'))
  const example = path.resolve('examples/openapi-3.2')
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  let portman: Portman | undefined
  try {
    const cliOptions = parse(readFileSync(path.join(example, 'portman-cli-options.yml'), 'utf8'))
    const source = path.join(example, 'scalar-galaxy.openapi.yml')
    const output = path.join(directory, 'collection.json')
    portman = new Portman({
      oaLocal: source,
      portmanConfigPath: path.resolve(cliOptions.portmanConfigFile),
      postmanConfigPath: path.resolve('postman-config.default.json'),
      ignoreCircularRefs: true,
      output
    })
    await portman.runOpenCollection()
    const collection = await fs.readJson(output)
    const requests = (items: any[]): any[] =>
      items.flatMap(item => (item.request ? [item] : requests(item.item || [])))
    const items = requests(collection.item)
    expect(items.map(item => item.request.method).sort()).toEqual(
      ['GET', 'QUERY', 'POST', 'GET', 'COPY', 'PUT', 'DELETE'].sort()
    )
    expect(
      items.find(item => item.request.method === 'QUERY').event[0].script.exec.join('\n')
    ).toContain('Status code is 2xx')
    const checkedIn = await fs.readJson(path.join(example, 'scalar-galaxy.postman.json'))
    const summarize = (items: any[]) =>
      requests(items)
        .map(item => ({
          name: item.name,
          method: item.request.method,
          checks: (item.event || [])
            .flatMap((event: any) => event.script?.exec || [])
            .filter((line: string) => line.includes('pm.test('))
        }))
        .sort((a, b) => a.name.localeCompare(b.name) || a.method.localeCompare(b.method))
    expect(summarize(collection.item)).toEqual(summarize(checkedIn.item))
    const bruno = portman.export({ format: 'bruno' }).data as BrunoArtifact
    const brunoDirectory = path.join(example, 'scalar-galaxy.bruno')
    const listFiles = (directory: string, prefix = ''): string[] =>
      readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        const relative = prefix + entry.name
        return entry.isDirectory()
          ? listFiles(path.join(directory, entry.name), relative + '/')
          : [relative]
      })
    expect(listFiles(brunoDirectory).sort()).toEqual(Object.keys(bruno.files).sort())
    for (const [file, content] of Object.entries(bruno.files)) {
      expect(readFileSync(path.join(brunoDirectory, file), 'utf8')).toBe(content)
    }
    // Bruno assigns fresh IDs on conversion. Compare the rest of the bundle.
    const withoutGeneratedIds = (value: any): any => {
      if (Array.isArray(value)) return value.map(withoutGeneratedIds)
      if (!value || typeof value !== 'object') return value
      return Object.fromEntries(
        Object.entries(value)
          .filter(([key]) => key !== 'uid' && key !== 'itemUid')
          .map(([key, child]) => [key, withoutGeneratedIds(child)])
      )
    }
    const bundle = portman.export({ format: 'bruno-json' }).data
    const checkedInBundle = await fs.readJson(path.join(example, 'scalar-galaxy.bruno.json'))
    expect(withoutGeneratedIds(bundle)).toEqual(withoutGeneratedIds(checkedInBundle))
  } finally {
    if (portman?.portmanTmpRoot) await fs.remove(portman.portmanTmpRoot)
    log.mockRestore()
    warn.mockRestore()
    await fs.remove(directory)
  }
}, 60000)
