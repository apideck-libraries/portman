import { spawn } from 'child_process'
import { createInterface } from 'readline'
import type { RuntimeScript } from '../core/model'

// All values crossing the process boundary are JSON. The context receives no
// host functions, modules, or objects. This is isolation for trusted scripts,
// not a security boundary for hostile code.
const prelude = String.raw`
const __state = {
  variables: Object.assign(Object.create(null), __input.variables),
  changes: Object.create(null),
  removed: [],
  request: __input.request,
  patches: [],
  logs: [],
  calls: [],
  pending: Object.create(null),
  nextId: 0,
  done: false,
  error: null
};
const portman = {
  variables: {
    get: name => __state.variables[name],
    set: (name, value) => {
      name = String(name);
      if (value === undefined || typeof value === 'function' || typeof value === 'symbol')
        throw new TypeError('Variable value must be JSON serializable');
      __state.variables[name] = value;
      __state.changes[name] = value;
      __state.removed = __state.removed.filter(n => n !== name);
    },
    unset: name => {
      name = String(name);
      delete __state.variables[name];
      delete __state.changes[name];
      if (!__state.removed.includes(name)) __state.removed.push(name);
    }
  },
  env: { get: name => __input.environment[name] },
  request: {
    get url() { return __state.request.url; },
    set url(value) { __state.request.url = String(value); __state.patches.push({kind:'url', value:String(value)}); },
    get method() { return __state.request.method; },
    set method(value) { __state.request.method = String(value); __state.patches.push({kind:'method', value:String(value)}); },
    get body() { return __state.request.body; },
    set body(value) { __state.request.body = value; __state.patches.push({kind:'body', value}); },
    headers: {
      get: name => __state.request.headers[String(name).toLowerCase()],
      set: (name, value) => {
        name = String(name).toLowerCase();
        __state.request.headers[name] = String(value);
        __state.patches.push({kind:'header', name, value:String(value)});
      },
      remove: name => {
        name = String(name).toLowerCase();
        delete __state.request.headers[name];
        __state.patches.push({kind:'header', name, value:null});
      }
    }
  },
  sendRequest: request => new Promise((resolve, reject) => {
    const id = ++__state.nextId;
    __state.pending[id] = {resolve, reject};
    __state.calls.push({id, request, variables: Object.assign({}, __state.variables)});
  }),
  log: (...values) => { __state.logs.push(values.map(v => typeof v === 'string' ? v : JSON.stringify(v)).join(' ')); }
};
`

// A separate process bounds the effect of synchronous loops and memory use.
// Only the parent performs HTTP requests, via the runner's fetch adapter.
const worker = String.raw`
const vm = require('node:vm');
const readline = require('node:readline');
const lines = readline.createInterface({input: process.stdin});
let context, timer;
const emit = value => process.stdout.write(JSON.stringify(value) + '\n');
const run = source => vm.runInContext(source, context, {timeout: 1000});
const literal = value => 'JSON.parse(' + JSON.stringify(JSON.stringify(value)) + ')';
lines.on('line', line => {
  try {
    const message = JSON.parse(line);
    if (message.type === 'start') {
      context = vm.createContext(Object.create(null), {codeGeneration: {strings: false, wasm: false}});
      run('const __input = ' + literal(message.input));
      run(PRELUDE);
      run('(async function(){\n' + message.code + '\n})().then(() => { __state.done = true }, e => { __state.error = String(e && e.message || e); __state.done = true })');
      timer = setInterval(() => {
        try {
          const state = JSON.parse(run('JSON.stringify({calls: __state.calls.splice(0), done: __state.done, error: __state.error, changes: __state.done ? __state.changes : undefined, removed: __state.done ? __state.removed : undefined, patches: __state.done ? __state.patches : undefined, logs: __state.done ? __state.logs : undefined})'));
          for (const call of state.calls) emit({type:'call', ...call});
          if (state.done) { clearInterval(timer); emit({type:'done', ...state}); }
        } catch (e) { clearInterval(timer); emit({type:'error', error:String(e.message)}); }
      }, 5);
    } else if (message.type === 'reply') {
      run('(() => { const p = __state.pending[' + Number(message.id) + ']; if (!p) return; delete __state.pending[' + Number(message.id) + ']; const m = ' + literal(message) + '; if (m.error) p.reject(new Error(m.error)); else { const r = m.response; p.resolve({status:r.status, headers:r.headers, text:() => r.text, json:() => JSON.parse(r.text)}); } })()');
    }
  } catch (e) { emit({type:'error', error:String(e.message)}); }
});
`.replace('PRELUDE', JSON.stringify(prelude))

export interface NativeScriptRequest {
  url: string
  method: string
  headers: Record<string, string>
  body?: unknown
}

export type ScriptPatch =
  | { kind: 'url' | 'method'; value: string }
  | { kind: 'body'; value: unknown }
  | { kind: 'header'; name: string; value: string | null }

export interface NativeScriptResult {
  changes: Record<string, unknown>
  removed: string[]
  patches: ScriptPatch[]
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

export async function runNativeScript(
  script: RuntimeScript,
  input: NativeScriptContext,
  send: (
    request: NativeScriptRequest,
    variables: Record<string, unknown>
  ) => Promise<NativeScriptResponse>,
  timeoutMs = 5000
): Promise<NativeScriptResult> {
  if (script.runtime !== 'portman' || script.phase !== 'before-request')
    throw new Error('Unsupported native script')
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('Invalid script timeout')
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--max-old-space-size=64', '-e', worker], {
      env: {},
      stdio: ['pipe', 'pipe', 'pipe']
    })
    let settled = false
    let calls = 0
    const finish = (error?: Error, result?: NativeScriptResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      child.kill('SIGKILL')
      if (error) reject(error)
      else resolve(result!)
    }
    const timer = setTimeout(
      () => finish(new Error('Native pre-request script timed out')),
      timeoutMs
    )
    const write = (value: unknown) => {
      if (!settled) child.stdin.write(JSON.stringify(value) + '\n')
    }
    child.on('error', error => finish(error))
    child.on('exit', () => finish(new Error('Native script process exited unexpectedly')))
    child.stdin.on('error', error => finish(error))
    const lines = createInterface({ input: child.stdout })
    lines.on('line', line => {
      if (settled) return
      if (line.length > 1024 * 1024) return finish(new Error('Native script output exceeds limit'))
      let message: any
      try {
        message = JSON.parse(line)
      } catch {
        return finish(new Error('Invalid native script output'))
      }
      if (message.type === 'error') finish(new Error('Native pre-request script: ' + message.error))
      else if (message.type === 'done') {
        if (message.error) finish(new Error('Native pre-request script: ' + message.error))
        else finish(undefined, message as NativeScriptResult)
      } else if (message.type === 'call') {
        if (++calls > 10) return finish(new Error('Native script HTTP request limit exceeded'))
        Promise.resolve()
          .then(() => send(message.request, message.variables))
          .then(
            response => write({ type: 'reply', id: message.id, response }),
            error => write({ type: 'reply', id: message.id, error: String(error.message || error) })
          )
      }
    })
    // Drain stderr so a failed worker cannot block on a full pipe.
    child.stderr.resume()
    write({ type: 'start', input, code: script.code })
  })
}
