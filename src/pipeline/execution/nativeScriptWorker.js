// Scripts are trusted. A worker limits CPU and heap usage, but is not a security boundary.
const { parentPort, workerData } = require('node:worker_threads')
const vm = require('node:vm')
const { webcrypto } = require('node:crypto')

const variables = Object.assign(Object.create(null), workerData.input.variables)
const changes = Object.create(null)
const removed = new Set()
const request = workerData.input.request
const logs = []
const pending = new Map()
let nextId = 0
let scriptIndex = 0

const send = value => parentPort.postMessage(JSON.parse(JSON.stringify(value)))
const log = (...values) =>
  logs.push(
    values.map(value => (typeof value === 'string' ? value : JSON.stringify(value))).join(' ')
  )

// Headers remain directly editable as properties. The convenience methods are
// non-enumerable so they do not cross the message boundary.
function attachHeaders() {
  const headers = request.headers
  Object.defineProperties(headers, {
    get: { configurable: true, value: name => headers[String(name).toLowerCase()] },
    set: {
      configurable: true,
      value: (name, value) => {
        headers[String(name).toLowerCase()] = String(value)
      }
    },
    remove: {
      configurable: true,
      value: name => {
        delete headers[String(name).toLowerCase()]
      }
    }
  })
}

function attachUrl() {
  let url = String(request.url)
  const setUrl = value => {
    url = String(value)
    const hashIndex = url.indexOf('#')
    const hash = hashIndex < 0 ? '' : url.slice(hashIndex)
    const address = hashIndex < 0 ? url : url.slice(0, hashIndex)
    const index = address.indexOf('?')
    if (index < 0) return
    const query = new URLSearchParams(address.slice(index + 1))
    const names = new Set(query.keys())
    request.query = (request.query || []).filter(entry => !names.has(entry.name))
    for (const [name, value] of query) request.query.push({ name, value })
    url = address.slice(0, index) + hash
  }
  Object.defineProperty(request, 'url', {
    enumerable: true,
    get: () => url,
    set: setUrl
  })
  setUrl(url)
}

const portman = {
  variables: {
    get: name => variables[String(name)],
    set: (name, value) => {
      name = String(name)
      if (value === undefined || typeof value === 'function' || typeof value === 'symbol')
        throw new TypeError('Variable value must be JSON serializable')
      variables[name] = value
      changes[name] = value
      removed.delete(name)
    },
    unset: name => {
      name = String(name)
      delete variables[name]
      delete changes[name]
      removed.add(name)
    }
  },
  env: { get: name => workerData.input.environment[String(name)] },
  request,
  sendRequest: input =>
    new Promise((resolve, reject) => {
      const id = ++nextId
      pending.set(id, { resolve, reject })
      send({ type: 'call', id, index: scriptIndex, request: input, variables })
    }),
  log
}

parentPort.on('message', message => {
  if (message.type !== 'reply') return
  const call = pending.get(message.id)
  if (!call) return
  pending.delete(message.id)
  if (message.error) call.reject(new Error(message.error))
  else {
    const response = message.response
    call.resolve({
      status: response.status,
      headers: response.headers,
      text: () => response.text,
      json: () => JSON.parse(response.text)
    })
  }
})

process.on('unhandledRejection', error => {
  send({ type: 'error', index: scriptIndex, error: String((error && error.message) || error) })
})

async function main() {
  attachHeaders()
  attachUrl()
  const context = vm.createContext(
    {
      portman,
      URL,
      URLSearchParams,
      crypto: webcrypto,
      console: { log, warn: log, error: log },
      setTimeout,
      clearTimeout
    },
    { codeGeneration: { strings: false, wasm: false } }
  )
  for (let index = 0; index < workerData.scripts.length; index++) {
    scriptIndex = index
    send({ type: 'start', index })
    try {
      const code = workerData.scripts[index].code
      await vm.runInContext('(async function(){\n' + code + '\n})()', context)
      attachHeaders()
    } catch (error) {
      send({ type: 'error', index, error: String((error && error.message) || error) })
      return
    }
  }
  send({ type: 'done', changes, removed: [...removed], request, logs })
}

main().catch(error =>
  send({ type: 'error', index: scriptIndex, error: String(error.message || error) })
)
