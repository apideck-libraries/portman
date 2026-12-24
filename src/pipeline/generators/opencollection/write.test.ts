import fs from 'fs'
import os from 'os'
import path from 'path'
import { BrunoOpenApiConverter } from '../../input/openapi'
import { fixtureDocument } from '../../../__tests__/testUtils/enrichmentFixtures'
import { writeOpenCollection } from './write'

it('writes bundled and directory layouts', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'portman-collection-test-'))
  try {
    const collection = new BrunoOpenApiConverter().convert(fixtureDocument).collection
    writeOpenCollection(collection, path.join(root, 'collection.yml'), 'bundled')
    writeOpenCollection(collection, path.join(root, 'directory'), 'directory')
    expect(fs.existsSync(path.join(root, 'collection.yml'))).toBe(true)
    expect(fs.existsSync(path.join(root, 'directory', 'opencollection.yml'))).toBe(true)
    expect(() =>
      writeOpenCollection(collection, path.join(root, 'directory'), 'directory')
    ).toThrow('must be empty')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
