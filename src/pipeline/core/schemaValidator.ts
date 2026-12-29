import Ajv from 'ajv'
import Ajv2020 from 'ajv/dist/2020'
import addFormats from 'ajv-formats'
import { normalizeJsonSchema } from '../utils/schema'
import { mapSchemaChildren } from '../../utils/jsonSchemaKeywords'

// Ajv also emits this function into standalone validators. Keep it
// self-contained so exported checks use the same flags as native checks.
function compatibleRegExp(pattern: string, flags: string): RegExp {
  try {
    return new RegExp(pattern, flags)
  } catch (error) {
    if (!flags.includes('u')) throw error
    return new RegExp(pattern, flags.replace('u', ''))
  }
}
// Standalone validators embed this function. Do not use Function#toString here,
// since coverage instrumentation can inject references to the test process.
const regexpEngine = Object.assign(compatibleRegExp, {
  code: `function compatibleRegExp(pattern, flags) {
    try {
      return new RegExp(pattern, flags)
    } catch (error) {
      if (!flags.includes('u')) throw error
      return new RegExp(pattern, flags.replace('u', ''))
    }
  }`
})

// Use the same dialect, formats and validation options for generated and
// native checks. Standalone generation additionally needs source code.
export function createSchemaValidator(
  schema: unknown,
  unknownFormats: string[] = [],
  standalone = false
): {
  ajv: Ajv | Ajv2020
  normalized: any
  ignoredFormats: string[]
  fallbackPatterns: string[]
  unsupportedPatterns: string[]
} {
  const normalized: any = normalizeJsonSchema(schema)
  const modern =
    normalized?.$schema?.includes('2020-12') ||
    /"(prefixItems|unevaluatedProperties|unevaluatedItems|dependentSchemas)"/.test(
      JSON.stringify(normalized) ?? ''
    )
  const Validator = modern ? Ajv2020 : Ajv
  const ajv = new Validator({
    allErrors: true,
    strict: false,
    code: { regExp: regexpEngine, ...(standalone ? { source: true } : {}) },
    logger: {
      log: () => {},
      error: () => {},
      warn: message => {
        throw new Error(String(message))
      }
    }
  })
  addFormats(ajv, { keywords: false })
  for (const format of unknownFormats) if (!ajv.formats[format]) ajv.addFormat(format, true)
  const ignoredFormats = new Set<string>()
  const fallbackPatterns = new Set<string>()
  const unsupportedPatterns = new Set<string>()
  const supportedPattern = (pattern: string): boolean => {
    try {
      new RegExp(pattern, 'u')
      return true
    } catch {
      try {
        new RegExp(pattern)
        fallbackPatterns.add(pattern)
        return true
      } catch {
        unsupportedPatterns.add(pattern)
        return false
      }
    }
  }
  const prepare = (schema: unknown): unknown => {
    if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return schema
    const node = mapSchemaChildren(schema as Record<string, unknown>, prepare)
    if (typeof node.pattern === 'string' && !supportedPattern(node.pattern)) delete node.pattern
    if (node.patternProperties && typeof node.patternProperties === 'object') {
      node.patternProperties = Object.fromEntries(
        Object.entries(node.patternProperties).filter(([pattern]) => supportedPattern(pattern))
      )
    }
    if (typeof node.format === 'string' && !ajv.formats[node.format]) {
      ignoredFormats.add(node.format)
      ajv.addFormat(node.format, true)
    }
    return node
  }
  // Collect formats independently of registration so repeated uses are
  // reported once, and keep the original input untouched.
  return {
    ajv,
    normalized: prepare(normalized),
    ignoredFormats: [...ignoredFormats],
    fallbackPatterns: [...fallbackPatterns],
    unsupportedPatterns: [...unsupportedPatterns]
  }
}
