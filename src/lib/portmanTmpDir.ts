import { mkdtempSync } from 'fs'
import { mkdtemp } from 'fs/promises'
import os from 'os'
import path from 'path'

export const createPortmanTmpRoot = (): Promise<string> =>
  mkdtemp(path.join(os.tmpdir(), 'portman-'))

export const createPortmanTmpRootSync = (): string =>
  mkdtempSync(path.join(os.tmpdir(), 'portman-'))

export const defaultPostmanCacheFile = (): string =>
  path.join(process.cwd(), '.portman', 'cache.json')
