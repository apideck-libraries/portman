import Ajv from 'ajv'
import Ajv2020 from 'ajv/dist/2020'
import addFormats from 'ajv-formats'
import { normalizeJsonSchema } from '../utils/schema'

// Use the same dialect, formats and validation options for generated and
// native checks. Standalone generation additionally needs source code.
export function createSchemaValidator(
  schema: unknown,
  unknownFormats: string[] = [],
  standalone = false
): { ajv: Ajv | Ajv2020; normalized: any } {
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
  return { ajv, normalized }
}
