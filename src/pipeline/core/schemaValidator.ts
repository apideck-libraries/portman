import Ajv from 'ajv'
import Ajv2020 from 'ajv/dist/2020'
import addFormats from 'ajv-formats'
import { normalizeJsonSchema } from '../utils/schema'
import { mapSchemaChildren } from '../../utils/jsonSchemaKeywords'

// An escaped hyphen outside a character class is a literal hyphen. Removing
// the redundant escape also makes patterns from older OpenAPI documents valid
// under Ajv's Unicode regular expression mode.
function normalizeHyphens(pattern: string): string {
  let result = ''
  let inClass = false
  for (let i = 0; i < pattern.length; i++) {
    const character = pattern[i]
    if (character === '\\' && i + 1 < pattern.length) {
      const next = pattern[++i]
      result += next === '-' && !inClass ? '-' : character + next
    } else {
      if (character === '[') inClass = true
      if (character === ']') inClass = false
      result += character
    }
  }
  return result
}

// Use the same dialect, formats and validation options for generated and
// native checks. Standalone generation additionally needs source code.
export function createSchemaValidator(
  schema: unknown,
  unknownFormats: string[] = [],
  standalone = false
): { ajv: Ajv | Ajv2020; normalized: any; ignoredFormats: string[] } {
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
    ...(standalone ? { code: { source: true } } : {}),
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
  const prepare = (schema: unknown): unknown => {
    if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return schema
    const node = mapSchemaChildren(schema as Record<string, unknown>, prepare)
    if (typeof node.pattern === 'string') node.pattern = normalizeHyphens(node.pattern)
    if (typeof node.format === 'string' && !ajv.formats[node.format]) {
      ignoredFormats.add(node.format)
      ajv.addFormat(node.format, true)
    }
    return node
  }
  // Collect formats independently of registration so repeated uses are
  // reported once, and keep the original input untouched.
  return { ajv, normalized: prepare(normalized), ignoredFormats: [...ignoredFormats] }
}
