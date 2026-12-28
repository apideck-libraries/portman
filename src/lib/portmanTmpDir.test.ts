import fs from '../utils/filesystem'
import os from 'os'
import path from 'path'
import { createPortmanTmpRoot, defaultPostmanCacheFile } from './portmanTmpDir'

describe('portmanTmpDir', () => {
  it('createPortmanTmpRoot creates a directory under os.tmpdir()', async () => {
    const root = await createPortmanTmpRoot()

    expect(root.startsWith(os.tmpdir())).toBe(true)
    expect(path.basename(root)).toMatch(/^portman-/)

    await fs.remove(root)
  })

  it('defaultPostmanCacheFile resolves to .portman/cache.json in the project directory', () => {
    expect(defaultPostmanCacheFile()).toEqual(path.join(process.cwd(), '.portman', 'cache.json'))
  })
})
