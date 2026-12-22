import type { OverwriteRequestConfig, VariationConfig } from '../types'

type Target = 'requestBody' | 'requestQueryParams' | 'requestHeaders'
type Rule =
  | 'requiredFields'
  | 'minimumNumberFields'
  | 'maximumNumberFields'
  | 'minLengthFields'
  | 'maxLengthFields'
type Case = { name: string; overwrite: OverwriteRequestConfig }

// Derive invalid request values from the source contract without depending on an output runtime.
export function fuzzCases(
  variation: VariationConfig,
  operationInput: unknown,
  pathItemInput: unknown
): Case[] {
  const operation = operationInput as any
  const pathItem = pathItemInput as any
  const cases: Case[] = []
  for (const config of variation.fuzzing || []) {
    for (const target of ['requestBody', 'requestQueryParams', 'requestHeaders'] as Target[]) {
      for (const settings of config[target] || []) {
        const emit = (rule: Rule, key: string, value?: unknown) => {
          if (!settings[rule]?.enabled || !key) return
          const change =
            rule === 'requiredFields'
              ? { key, remove: true }
              : { key, value, overwrite: true, disable: false }
          const field =
            target === 'requestBody'
              ? 'overwriteRequestBody'
              : target === 'requestQueryParams'
                ? 'overwriteRequestQueryParams'
                : 'overwriteRequestHeaders'
          cases.push({ name: rule + ' ' + key, overwrite: { [field]: [change] } })
        }
        const bounds = (schema: any, key: string) => {
          if (!schema) return
          if (typeof schema.minimum === 'number')
            emit('minimumNumberFields', key, schema.minimum - 1)
          if (typeof schema.maximum === 'number')
            emit('maximumNumberFields', key, schema.maximum + 1)
          if (settings.minLengthFields?.enabled && typeof schema.minLength === 'number') {
            if (schema.minLength > 100001)
              throw new Error('Fuzz minimum length exceeds 100000 characters')
            emit('minLengthFields', key, 'a'.repeat(Math.max(0, schema.minLength - 1)))
          }
          if (settings.maxLengthFields?.enabled && typeof schema.maxLength === 'number') {
            if (schema.maxLength > 100000)
              throw new Error('Fuzz maximum length exceeds 100000 characters')
            emit('maxLengthFields', key, 'a'.repeat(schema.maxLength + 1))
          }
        }
        if (target === 'requestBody') {
          const content = operation?.requestBody?.content || {}
          const media = Object.keys(content).find(key => key.includes('json'))
          const seen = new Set<object>()
          const visit = (schema: any, path: string) => {
            if (!schema || typeof schema !== 'object' || seen.has(schema)) return
            seen.add(schema)
            bounds(schema, path)
            for (const key of schema.required || []) {
              if (!schema.properties?.[key]?.nullable)
                emit('requiredFields', path ? path + '.' + key : key)
            }
            for (const [key, child] of Object.entries(schema.properties || {}))
              visit(child, path ? path + '.' + key : key)
            if (schema.items) visit(schema.items, path + '[0]')
            for (const branch of [
              ...(schema.allOf || []),
              ...(schema.oneOf || []),
              ...(schema.anyOf || [])
            ])
              visit(branch, path)
            seen.delete(schema)
          }
          if (media) visit((content[media] as any)?.schema, '')
        } else {
          const location = target === 'requestQueryParams' ? 'query' : 'header'
          const parameters = [...(pathItem?.parameters || []), ...(operation?.parameters || [])]
          for (const parameter of parameters) {
            if (parameter.in !== location || !parameter.name) continue
            if (parameter.required) emit('requiredFields', parameter.name)
            bounds(parameter.schema, parameter.name)
          }
        }
      }
    }
  }
  return cases
}
