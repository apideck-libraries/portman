import * as fs from 'fs'
import * as promises from 'fs/promises'
import path from 'path'

type WriteOptions = Parameters<typeof fs.writeFileSync>[2]
type JsonOptions = { spaces?: number; EOL?: string; finalNewline?: boolean }

function parseJson(text: string): any {
  return JSON.parse(text.replace(/^\uFEFF/, ''))
}

function formatJson(value: unknown, options: JsonOptions = {}): string {
  const eol = options.EOL ?? '\n'
  const json = JSON.stringify(value, null, options.spaces).replace(/\n/g, eol)
  return json + (options.finalNewline === false ? '' : eol)
}

async function ensureDir(directory: string): Promise<void> {
  await promises.mkdir(directory, { recursive: true })
}

function ensureDirSync(directory: string): void {
  fs.mkdirSync(directory, { recursive: true })
}

async function outputFile(
  file: string,
  data: string | NodeJS.ArrayBufferView,
  options?: WriteOptions
): Promise<void> {
  await ensureDir(path.dirname(file))
  await promises.writeFile(file, data, options)
}

function outputFileSync(
  file: string,
  data: string | NodeJS.ArrayBufferView,
  options?: WriteOptions
): void {
  ensureDirSync(path.dirname(file))
  fs.writeFileSync(file, data, options)
}

async function readJson(file: string): Promise<any> {
  return parseJson(await promises.readFile(file, 'utf8'))
}

function readJsonSync(file: string): any {
  return parseJson(fs.readFileSync(file, 'utf8'))
}

async function writeJson(file: string, value: unknown, options?: JsonOptions): Promise<void> {
  await promises.writeFile(file, formatJson(value, options))
}

async function outputJson(file: string, value: unknown, options?: JsonOptions): Promise<void> {
  await outputFile(file, formatJson(value, options))
}

async function pathExists(file: string): Promise<boolean> {
  try {
    await promises.access(file)
    return true
  } catch {
    return false
  }
}

async function emptyDir(directory: string): Promise<void> {
  await ensureDir(directory)
  const entries = await promises.readdir(directory)
  await Promise.all(
    entries.map(entry => promises.rm(path.join(directory, entry), { recursive: true, force: true }))
  )
}

export default {
  readFileSync: fs.readFileSync,
  writeFileSync: fs.writeFileSync,
  existsSync: fs.existsSync,
  statSync: fs.statSync,
  readdirSync: fs.readdirSync,
  mkdirSync: fs.mkdirSync,
  mkdtempSync: fs.mkdtempSync,
  readFile: promises.readFile,
  writeFile: promises.writeFile,
  mkdtemp: promises.mkdtemp,
  readdir: promises.readdir,
  rm: promises.rm,
  rmdir: promises.rmdir,
  appendFile: promises.appendFile,
  ensureDir,
  ensureDirSync,
  outputFile,
  outputFileSync,
  readJson,
  readJSON: readJson,
  readJsonSync,
  writeJson,
  writeJSON: writeJson,
  outputJson,
  pathExists,
  emptyDir,
  remove: (file: string): Promise<void> => promises.rm(file, { recursive: true, force: true }),
  removeSync: (file: string): void => fs.rmSync(file, { recursive: true, force: true })
}
