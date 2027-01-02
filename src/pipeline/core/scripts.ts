import fs from '../../utils/filesystem'
import type { PortmanOperation, RuntimeScript } from './model'

export function readScript(file: string): string {
  if (file.startsWith('file:')) {
    const path = file.slice(5)
    if (!fs.existsSync(path) || !fs.statSync(path).isFile())
      throw new Error('Script file not found: ' + path)
    return fs.readFileSync(path, 'utf8')
  }
  return fs.existsSync(file) && fs.statSync(file).isFile() ? fs.readFileSync(file, 'utf8') : file
}

export function addPreRequestScripts(
  op: PortmanOperation,
  scripts: string[] = [],
  runtime: RuntimeScript['runtime'] = 'postman'
): void {
  for (const code of scripts)
    op.scripts.push({ runtime, phase: 'before-request', code: readScript(code) })
}
