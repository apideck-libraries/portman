import { execFileSync } from 'child_process'
import os from 'os'
import path from 'path'
import fs from '../../utils/filesystem'
import { Portman } from '../../Portman'

it('converts the Scalar Galaxy 3.2 example with QUERY and COPY', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-scalar-'))
  const example = path.resolve('examples/openapi-3.2')
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  try {
    const source = path.join(directory, 'scalar.yaml')
    const output = path.join(directory, 'collection.json')
    execFileSync(process.execPath, [path.join(example, 'prepare.cjs'), source])
    const portman = new Portman({
      oaLocal: source,
      portmanConfigPath: path.join(example, 'portman-config.json'),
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
  } finally {
    log.mockRestore()
    warn.mockRestore()
    await fs.remove(directory)
  }
}, 60000)
