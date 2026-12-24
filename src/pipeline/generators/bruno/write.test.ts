import fs from 'fs'
import os from 'os'
import path from 'path'
import { writeBrunoCollection } from './write'

it('writes files and rejects unsafe artifact paths', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'portman-bruno-write-'))
  try {
    const destination = path.join(root, 'collection')
    expect(() => writeBrunoCollection({ files: { '../outside': 'bad' } }, destination)).toThrow(
      'Invalid Bruno artifact path'
    )
    writeBrunoCollection({ files: { 'bruno.json': '{}' } }, destination)
    expect(fs.readFileSync(path.join(destination, 'bruno.json'), 'utf8')).toBe('{}')
    expect(() => writeBrunoCollection({ files: {} }, destination)).toThrow('must be empty')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
