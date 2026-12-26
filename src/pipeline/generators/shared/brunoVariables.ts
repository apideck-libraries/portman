import { clone } from '../../core/model'
import type { PortmanCollection } from '../../core/model'

// Bruno variable names cannot contain JSON path brackets. Allocate stable
// aliases for generated assignments and update template references together.
export function prepareBrunoVariables(input: PortmanCollection): PortmanCollection {
  const result = clone(input)
  const operations = Object.values(result.operations)
  const assigned = new Set(operations.flatMap(op => op.variableAssignments.map(a => a.name)))
  const names = new Set(assigned)
  for (const variable of result.collection.request?.variables || []) names.add(variable.name)
  for (const environment of result.collection.config?.environments || [])
    for (const variable of environment.variables || []) if (variable.name) names.add(variable.name)
  const aliases = new Map<string, string>()
  for (const name of names) {
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue
    // Only rename names that Portman actually assigns.
    if (!assigned.has(name)) continue
    let base = name.replace(/\W+/g, '_').replace(/^_+|_+$/g, '') || 'variable'
    if (/^\d/.test(base)) base = '_' + base
    let alias = base
    let index = 1
    while (names.has(alias)) alias = base + '_' + index++
    names.add(alias)
    aliases.set(name, alias)
    ;(result.metadata.issues ||= []).push({
      severity: 'warning',
      capability: 'variable-assignment',
      message:
        'Bruno-compatible variable alias: ' +
        name +
        ' -> ' +
        alias +
        '. Custom scripts using the original name may need updating.'
    })
  }
  if (!aliases.size) return result
  const replace = (value: any): any => {
    if (typeof value === 'string') {
      for (const [name, alias] of aliases)
        value = value.split('{{' + name + '}}').join('{{' + alias + '}}')
      return value
    }
    if (Array.isArray(value)) return value.map(replace)
    if (value && typeof value === 'object')
      for (const key of Object.keys(value)) value[key] = replace(value[key])
    return value
  }
  replace(result.collection)
  for (const variable of [
    ...(result.collection.request?.variables || []),
    ...(result.collection.config?.environments || []).flatMap(env => env.variables || [])
  ]) {
    if (variable.name && aliases.has(variable.name)) variable.name = aliases.get(variable.name)!
  }
  for (const op of operations) {
    replace(op.assertions)
    for (const assignment of op.variableAssignments) {
      const alias = aliases.get(assignment.name)
      replace(assignment)
      if (alias) assignment.name = alias
    }
  }
  return result
}
