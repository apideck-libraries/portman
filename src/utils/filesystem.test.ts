import * as fs from 'fs/promises'
import os from 'os'
import path from 'path'
import files from './filesystem'

it('writes and reads JSON, creates parent directories and removes files and directories', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-filesystem-'))
  try {
    const target = path.join(directory, 'nested', 'data.json')
    await files.outputJson(target, { name: 'Portman' }, { spaces: 2 })
    expect(await files.readJson(target)).toEqual({ name: 'Portman' })
    expect(await fs.readFile(target, 'utf8')).toBe('{\n  "name": "Portman"\n}\n')
    expect(await files.pathExists(target)).toBe(true)
    await files.emptyDir(path.dirname(target))
    expect(await fs.readdir(path.dirname(target))).toEqual([])
    await files.remove(path.dirname(target))
    expect(await files.pathExists(target)).toBe(false)
  } finally {
    await fs.rm(directory, { recursive: true, force: true })
  }
})

it('reads JSON with a byte order mark and writes files synchronously', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-filesystem-'))
  try {
    const target = path.join(directory, 'nested', 'data.json')
    files.outputFileSync(target, '\uFEFF{"ok":true}', 'utf8')
    expect(files.readJsonSync(target)).toEqual({ ok: true })
    files.removeSync(path.dirname(target))
    expect(files.existsSync(target)).toBe(false)
  } finally {
    await fs.rm(directory, { recursive: true, force: true })
  }
})
