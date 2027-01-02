import fs from '../../utils/filesystem'
import type { RuntimeScript } from './model'
import type {
  ScriptConfig,
  OperationScriptConfig,
  OperationPreRequestScriptConfig
} from '../../types/PortmanConfig'

export function readScript(file: string): string {
  if (file.startsWith('file:')) {
    const path = file.slice(5)
    if (!fs.existsSync(path) || !fs.statSync(path).isFile())
      throw new Error('Script file not found: ' + path)
    return fs.readFileSync(path, 'utf8')
  }
  return fs.existsSync(file) && fs.statSync(file).isFile() ? fs.readFileSync(file, 'utf8') : file
}

export function normalizeScripts(scripts: ScriptConfig[] = []): RuntimeScript[] {
  return scripts.map(script => ({
    runtime: script.runtime,
    phase: script.type,
    code: readScript(script.code)
  }))
}

export function normalizeOperationScripts(
  scripts: OperationScriptConfig[] = [],
  legacy: OperationPreRequestScriptConfig[] = []
): (Omit<OperationScriptConfig, 'scripts'> & { scripts: RuntimeScript[] })[] {
  return [
    ...legacy.map(({ scripts: codes, ...selector }) => ({
      ...selector,
      scripts: normalizeScripts(
        codes.map(code => ({ type: 'before-request', runtime: 'postman', code }))
      )
    })),
    ...scripts.map(({ scripts: entries, ...selector }) => ({
      ...selector,
      scripts: normalizeScripts(entries)
    }))
  ]
}
