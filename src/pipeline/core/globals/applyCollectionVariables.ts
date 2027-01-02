import type { PortmanConfig } from '../../../types'
import type { PortmanCollection } from '../model'
import { readScript } from '../scripts'

export function applyCollectionVariables(
  result: PortmanCollection,
  globals: PortmanConfig['globals']
): void {
  if (globals?.collectionVariables) {
    result.metadata.configuredVariables = [
      ...new Set([
        ...(result.metadata.configuredVariables || []),
        ...Object.keys(globals.collectionVariables)
      ])
    ]
    result.collection.request ||= {}
    const variables = (result.collection.request.variables ||= [])
    for (const [name, value] of Object.entries(globals.collectionVariables)) {
      const variable = {
        name,
        value:
          typeof value === 'string'
            ? value
            : {
                type:
                  typeof value === 'number'
                    ? ('number' as const)
                    : typeof value === 'boolean'
                      ? ('boolean' as const)
                      : value === null
                        ? ('null' as const)
                        : ('object' as const),
                data: JSON.stringify(value)
              }
      }
      const index = variables.findIndex(v => v.name === name)
      if (index >= 0) variables[index] = variable
      else variables.push(variable)
      // Environment values take precedence during execution. Keep matching
      // generated server variables and other environment defaults in sync.
      for (const environment of result.collection.config?.environments || []) {
        const entry = environment.variables?.find(v => v.name === name)
        if (entry && 'value' in entry) {
          entry.value = variable.value
        }
      }
    }
  }
  for (const [phase, scripts] of [
    ['before-request', globals?.collectionPreRequestScripts],
    ['tests', globals?.collectionTestScripts]
  ] as const) {
    for (const code of scripts || []) {
      result.collection.request ||= {}
      result.collection.request.scripts ||= []
      // Runtime-specific scripts are emitted by the matching output plugin.
      result.metadata.globalScripts ||= []
      result.metadata.globalScripts.push({ runtime: 'postman', phase, code: readScript(code) })
    }
  }
  for (const [runtime, scripts] of [
    ['bruno', globals?.collectionBrunoPreRequestScripts],
    ['portman', globals?.collectionPortmanPreRequestScripts]
  ] as const) {
    for (const code of scripts || []) {
      result.metadata.globalScripts ||= []
      result.metadata.globalScripts.push({
        runtime,
        phase: 'before-request',
        code: readScript(code)
      })
    }
  }
}
