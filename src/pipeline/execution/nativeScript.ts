import path from 'path'
import { Worker } from 'worker_threads'
import type { RuntimeScript } from '../core/model'

export interface NativeScriptRequest {
  url: string
  method: string
  headers: Record<string, string>
  query?: { name: string; value: string }[]
  body?: unknown
}

export interface NativeScriptResult {
  changes: Record<string, unknown>
  removed: string[]
  request: NativeScriptRequest
  logs: string[]
}

export interface NativeScriptResponse {
  status: number
  headers: Record<string, string>
  text: string
}

export interface NativeScriptContext {
  variables: Record<string, unknown>
  environment: Record<string, unknown>
  request: NativeScriptRequest
}

type Send = (
  request: NativeScriptRequest,
  variables: Record<string, unknown>
) => Promise<NativeScriptResponse>

const maxMessageBytes = 1024 * 1024
const maxLogBytes = 64 * 1024

export class NativeScriptError extends Error {
  constructor(
    message: string,
    public readonly logs: string[]
  ) {
    super(message)
    Object.setPrototypeOf(this, NativeScriptError.prototype)
  }
}

/** Run trusted scripts in one worker for the current request. */
export async function runNativeScripts(
  scripts: RuntimeScript[],
  input: NativeScriptContext,
  send: Send,
  timeoutMs = 5000
): Promise<NativeScriptResult> {
  const unsupported = scripts.find(s => s.runtime !== 'portman' || s.phase !== 'before-request')
  if (unsupported)
    throw new Error(
      'Unsupported Portman script phase: ' + unsupported.phase + ' (main request not sent)'
    )
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2147483647)
    throw new Error('Invalid script timeout')
  if (!scripts.length) return { changes: {}, removed: [], request: input.request, logs: [] }

  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'nativeScriptWorker.js'), {
      workerData: {
        scripts,
        maxLogBytes,
        input: { ...input, request: { ...input.request, query: input.request.query || [] } }
      },
      env: {},
      resourceLimits: { maxOldGenerationSizeMb: 64 }
    })
    let settled = false
    let index = 0
    let calls = 0
    const logs: string[] = []
    let logBytes = 0
    let timer: NodeJS.Timeout
    const finish = (error?: Error, result?: NativeScriptResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      void worker.terminate().catch(() => undefined)
      if (error) reject(error)
      else resolve(result!)
    }
    const fail = (message: string) =>
      finish(
        new NativeScriptError(
          'Native pre-request script #' +
            (index + 1) +
            ' failed (main request not sent): ' +
            message,
          logs
        )
      )
    const resetTimer = () => {
      clearTimeout(timer)
      timer = setTimeout(() => fail('timed out'), timeoutMs)
    }
    resetTimer()
    worker.on('error', error => fail(error instanceof Error ? error.message : String(error)))
    worker.on('exit', code => {
      if (!settled) fail('worker exited with code ' + code)
    })
    worker.on('message', message => {
      if (settled) return
      if (Buffer.byteLength(JSON.stringify(message)) > maxMessageBytes)
        return fail('message exceeds 1 MiB limit')
      if (message.type === 'start') {
        index = message.index
        calls = 0
        resetTimer()
      } else if (message.type === 'log') {
        logBytes += Buffer.byteLength(String(message.line), 'utf8')
        if (logBytes > maxLogBytes) return fail('script logs exceed 64 KiB limit')
        logs.push(message.line)
      } else if (message.type === 'error') {
        index = message.index
        fail(message.error)
      } else if (message.type === 'done') finish(undefined, { ...message, logs })
      else if (message.type === 'call') {
        if (++calls > 10) return fail('HTTP request limit exceeded')
        Promise.resolve()
          .then(() => send(message.request, message.variables))
          .then(
            response => {
              if (settled) return
              const reply = { type: 'reply', id: message.id, response }
              if (Buffer.byteLength(JSON.stringify(reply)) > maxMessageBytes)
                worker.postMessage({
                  type: 'reply',
                  id: message.id,
                  error: 'Response exceeds 1 MiB message limit'
                })
              else worker.postMessage(reply)
            },
            error => {
              if (!settled)
                worker.postMessage({
                  type: 'reply',
                  id: message.id,
                  error: String(error instanceof Error ? error.message : error)
                })
            }
          )
      }
    })
  })
}

export function runNativeScript(
  script: RuntimeScript,
  input: NativeScriptContext,
  send: Send,
  timeoutMs?: number
): Promise<NativeScriptResult> {
  return runNativeScripts([script], input, send, timeoutMs)
}
