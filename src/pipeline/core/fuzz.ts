import { resolveRef } from '../utils/openapiReferences'
import type { OverwriteRequestConfig, VariationConfig } from '../../types'
import { get } from 'lodash'
import { parseJsonTemplate } from '../utils/jsonTemplates'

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
  pathItemInput: unknown,
  requestInput?: unknown,
  document?: unknown,
  warn: (message: string) => void = () => undefined
): Case[] {
  const operation = operationInput as any
  const pathItem = pathItemInput as any
  const cases: Case[] = []
  const request = requestInput as any
  let body: any
  try {
    if (request?.body?.type === 'json') body = parseJsonTemplate(request.body.data)
  } catch {
    /* No JSON body. */
  }
  for (const config of variation.fuzzing || []) {
    for (const target of ['requestBody', 'requestQueryParams', 'requestHeaders'] as Target[]) {
      for (const settings of config[target] || []) {
        const firstCase = cases.length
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
          const labels: Record<Rule, string> = {
            requiredFields: 'required',
            minimumNumberFields: 'minimum number value',
            maximumNumberFields: 'maximum number value',
            minLengthFields: 'minimum length',
            maxLengthFields: 'maximum length'
          }
          cases.push({ name: labels[rule] + ' ' + key, overwrite: { [field]: [change] } })
        }
        const bounds = (schema: any, key: string) => {
          if (!schema) return
          const current =
            target === 'requestBody'
              ? get(body, key)
              : target === 'requestHeaders'
                ? request?.headers?.find((h: any) => h.name.toLowerCase() === key.toLowerCase())
                    ?.value
                : request?.params?.find((p: any) => p.type === 'query' && p.name === key)?.value
          const templated = typeof current === 'string' && current.includes('{{')
          if (typeof schema.minimum === 'number')
            emit('minimumNumberFields', key, schema.minimum - 1)
          if (typeof schema.maximum === 'number')
            emit('maximumNumberFields', key, schema.maximum + 1)
          if (settings.minLengthFields?.enabled && typeof schema.minLength === 'number') {
            if (!templated && current !== undefined) {
              const length = Math.max(0, schema.minLength - 1)
              const value = Array.isArray(current)
                ? current.slice(0, length)
                : typeof current === 'number'
                  ? Number(String(current).slice(0, length)) || 0
                  : String(current).slice(0, length)
              emit('minLengthFields', key, value)
            }
          }
          if (settings.maxLengthFields?.enabled && typeof schema.maxLength === 'number') {
            if (!templated && current !== undefined) {
              const length = schema.maxLength + 1
              // Bound allocations per case. Skip only this case when a schema
              // would generate an exceptionally large payload.
              if (
                !Number.isSafeInteger(length) ||
                length > 10_000_000 ||
                (Array.isArray(current) && length > 1_000_000)
              ) {
                warn('Fuzz maximum length is too large to generate for ' + key + ': ' + length)
                return
              }
              const value = Array.isArray(current)
                ? [...current, ...Array(length).fill(current[0])]
                : typeof current === 'number'
                  ? Number(String(current).padEnd(length, '0')) || current
                  : String(current).padEnd(length, String(current)[0] || 'a')
              emit('maxLengthFields', key, value)
            }
          }
        }
        if (target === 'requestBody') {
          const content = operation?.requestBody?.content || {}
          const media = Object.keys(content).find(key => key.includes('json'))
          const seen = new Set<object>()
          const visit = (schema: any, path: string) => {
            if (!schema || typeof schema !== 'object' || seen.has(schema)) return
            seen.add(schema)
            if (schema.$ref?.startsWith('#/')) {
              const target = resolveRef<any>(document, schema.$ref)
              visit(target, path)
              seen.delete(schema)
              return
            }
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
          const parameters = new Map<string, any>()
          for (const entry of [...(pathItem?.parameters || []), ...(operation?.parameters || [])]) {
            const parameter = entry?.$ref ? resolveRef<any>(document, entry.$ref) : entry
            if (parameter?.in && parameter?.name)
              parameters.set(parameter.in + ':' + parameter.name, parameter)
          }
          for (const parameter of parameters.values()) {
            if (parameter.in !== location || !parameter.name) continue
            if (parameter.required) emit('requiredFields', parameter.name)
            bounds(parameter.schema, parameter.name)
          }
        }
        if (target === 'requestBody') {
          const order = [
            'required ',
            'minimum number value ',
            'maximum number value ',
            'minimum length ',
            'maximum length '
          ]
          const rank = (name: string) => order.findIndex(prefix => name.startsWith(prefix))
          const generated = cases.splice(firstCase)
          cases.push(...generated.sort((a, b) => rank(a.name) - rank(b.name)))
        }
      }
    }
  }
  return cases
}
