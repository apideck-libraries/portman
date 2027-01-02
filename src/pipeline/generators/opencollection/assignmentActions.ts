import { toPath } from 'lodash'
import type { PortmanOperation, VariableAssignment } from '../../core/model'

interface SetVariableAction {
  type: 'set-variable'
  phase: 'after-response'
  selector: { method: 'jsonq'; expression: string }
  variable: { name: string; scope: 'runtime' }
}

const unsafe = new Set(['__proto__', 'prototype', 'constructor', '*'])

function referencesVariable(value: unknown, names: string[]): boolean {
  if (typeof value === 'string')
    return names.some(
      name => value.includes('{{' + name + '}}') || value.includes('{{{' + name + '}}}')
    )
  if (Array.isArray(value)) return value.some(item => referencesVariable(item, names))
  if (value && typeof value === 'object')
    return Object.entries(value).some(
      ([key, item]) => key === 'custom' || referencesVariable(item, names)
    )
  return false
}

function selectorFor(assignment: VariableAssignment): string | undefined {
  if (assignment.source === 'response.header' && assignment.path)
    return 'res.headers[' + JSON.stringify(assignment.path.toLowerCase()) + ']'
  if (assignment.source !== 'response.body' || !assignment.path || assignment.path === '.')
    return undefined
  const parts = toPath(assignment.path)
  if (!parts.length || parts.some(part => unsafe.has(part))) return undefined
  return (
    'res.body' +
    parts
      .map(part =>
        /^\d+$/.test(part) ? '[' + Number(part) + ']' : '[' + JSON.stringify(part) + ']'
      )
      .join('')
  )
}

/**
 * Actions run separately from test scripts. Preserve the script when ordering,
 * logging or the source cannot be represented by an action.
 */
export function assignmentActions(
  op: PortmanOperation,
  logAssignments: boolean | undefined,
  hasOtherScripts: boolean
): SetVariableAction[] | undefined {
  if (logAssignments !== false || hasOtherScripts || op.scripts.some(s => s.phase === 'tests'))
    return undefined
  const assignments = op.variableAssignments
  if (!assignments.length) return undefined
  const names = assignments.map(a => a.name)
  if (new Set(names).size !== names.length || referencesVariable(op.assertions, names))
    return undefined
  const actions: SetVariableAction[] = []
  for (const assignment of assignments) {
    const expression = selectorFor(assignment)
    if (!assignment.name || !expression) return undefined
    actions.push({
      type: 'set-variable',
      phase: 'after-response',
      selector: { method: 'jsonq', expression },
      variable: { name: assignment.name, scope: 'runtime' }
    })
  }
  return actions
}
