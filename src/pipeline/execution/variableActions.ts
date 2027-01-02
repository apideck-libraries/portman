import type { RequestVariables, VariableScope } from './scopedVariables'

type Phase = 'before-request' | 'after-response'
const scopes: VariableScope[] = ['runtime', 'request', 'folder', 'collection', 'environment']
const forbidden = new Set(['__proto__', 'prototype', 'constructor'])

/** A deliberately small subset of jsonq: req/res property paths and array indexes. */
export function actionPath(expression: string, phase: Phase): (string | number)[] {
  const root = phase === 'before-request' ? 'req' : 'res'
  if (typeof expression !== 'string' || expression.length > 512 || !expression.startsWith(root))
    throw new Error('Unsupported OpenCollection selector: ' + String(expression).slice(0, 512))
  const path: (string | number)[] = []
  const token = /^(?:\.([A-Za-z_$][\w$-]*)|\[(\d+|"(?:[^"\\]|\\.)*"|'[^'\\]*')\])/
  let position = root.length
  while (position < expression.length) {
    const match = token.exec(expression.slice(position))
    if (!match) throw new Error('Unsupported OpenCollection selector: ' + expression)
    let key: string | number = match[1] || match[2]
    if (match[2]) {
      if (/^\d+$/.test(key as string)) key = Number(key)
      else if (String(key).startsWith('"')) key = JSON.parse(String(key))
      else key = String(key).slice(1, -1)
    }
    if (forbidden.has(String(key)))
      throw new Error('Unsupported OpenCollection selector: ' + expression)
    path.push(key)
    position += match[0].length
  }
  if (!path.length) throw new Error('Unsupported OpenCollection selector: ' + expression)
  const fields =
    phase === 'before-request'
      ? ['url', 'method', 'headers', 'body']
      : ['status', 'headers', 'body', 'text', 'elapsedMs']
  if (
    !fields.includes(String(path[0])) ||
    (path.length > 1 && !['headers', 'body'].includes(String(path[0])))
  )
    throw new Error('Unsupported OpenCollection selector: ' + expression)
  return path
}

export function validateVariableActions(actions: any[]): void {
  for (const action of actions) {
    if (action.disabled) continue
    const phase = action.phase || 'after-response'
    if (
      action.type !== 'set-variable' ||
      !['before-request', 'after-response'].includes(phase) ||
      action.selector?.method !== 'jsonq' ||
      !action.variable?.name ||
      !scopes.includes(action.variable.scope)
    )
      throw new Error('Unsupported OpenCollection action')
    actionPath(action.selector.expression, phase)
  }
}

export function executeVariableActions(
  actions: any[],
  phase: Phase,
  context: unknown,
  variables: RequestVariables
): void {
  for (const action of actions) {
    if (action.disabled || (action.phase || 'after-response') !== phase) continue
    const path = actionPath(action.selector.expression, phase)
    let value: any = (context as Record<string, unknown>)[
      phase === 'before-request' ? 'req' : 'res'
    ]
    let previous: string | number = ''
    for (let key of path) {
      if (previous === 'headers' && typeof key === 'string') key = key.toLowerCase()
      if (
        value === null ||
        typeof value !== 'object' ||
        !Object.prototype.hasOwnProperty.call(value, key)
      ) {
        value = undefined
        break
      }
      value = value[key]
      previous = key
    }
    if (value === undefined)
      throw new Error('OpenCollection selector returned no value: ' + action.selector.expression)
    variables.set(action.variable.name, value, action.variable.scope)
  }
}
