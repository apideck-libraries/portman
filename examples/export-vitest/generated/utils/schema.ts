import Ajv from 'ajv'
import Ajv2020 from 'ajv/dist/2020'
import addFormats from 'ajv-formats'

const regExp = Object.assign((pattern: string, flags: string) => {
  try { return new RegExp(pattern, flags) }
  catch (error) { if (!flags.includes("u")) throw error; return new RegExp(pattern, flags.replace("u", "")) }
}, { code: "function regExp(pattern, flags) { return new RegExp(pattern, flags) }" })
export function compileSchema(schema: unknown, modern = false, formats: string[] = []) {
  const Validator = modern ? Ajv2020 : Ajv
  const ajv = new Validator({ strict: false, allErrors: true, code: { regExp } })
  addFormats(ajv, { keywords: false })
  for (const format of formats) if (!ajv.formats[format]) ajv.addFormat(format, true)
  return ajv.compile(schema as object)
}
