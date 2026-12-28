import { resolvePointer } from './jsonPointer'
export { resolvePointer, resolveLocalRef } from './jsonPointer'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyObject = Record<string, any>

export interface EmbedRefDefinitionsResult {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  schema: any
  // true when every $ref in the schema now points at an embedded definition
  resolved: boolean
}

// Keys whose values are data, not schemas, so a "$ref" string inside them must not be followed
const DATA_KEYS = new Set(['example', 'examples', 'enum', 'const', 'default'])

// Keys whose values map arbitrary names to schemas. The names are not keywords, so a property
// called "default" or "x-foo" is a schema like any other
const SCHEMA_MAP_KEYS = new Set([
  'properties',
  'patternProperties',
  'dependentSchemas',
  'definitions',
  '$defs'
])

// Vendor extensions hold arbitrary metadata, just like the data keywords
const isDataKey = (key: string): boolean => DATA_KEYS.has(key) || key.startsWith('x-')

const DEFINITIONS_KEY = 'definitions'

const definitionNameFor = (ref: string, taken: Set<string>): string => {
  const componentMatch = ref.match(/^#\/components\/schemas\/([^/]+)$/)
  const base = componentMatch
    ? decodeURIComponent(componentMatch[1]).replace(/~1/g, '/').replace(/~0/g, '~')
    : ref.slice(2)
  const safe = base.replace(/[^A-Za-z0-9_.-]/g, '_') || 'ref'
  let name = safe
  let i = 2
  while (taken.has(name)) name = `${safe}_${i++}`
  taken.add(name)
  return name
}

/**
 * Makes a response schema that still contains local `$ref`s (left behind when circular references
 * are ignored during dereferencing) self-contained, so it can be validated by a JSON Schema
 * validator such as Ajv.
 *
 * Every referenced schema is copied from the OpenAPI document into a `definitions` map and the
 * `$ref`s are rewritten to point at it. Recursive schemas stay recursive, which JSON Schema
 * supports. The original schema is wrapped in `allOf` so a root-level `$ref` keeps working with
 * validators that ignore keywords next to `$ref`.
 */
export const embedRefDefinitions = (
  // eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types, @typescript-eslint/no-explicit-any
  schema: any,
  oasDoc?: AnyObject
): EmbedRefDefinitionsResult => {
  if (!schema || typeof schema !== 'object' || !JSON.stringify(schema).includes('"$ref"')) {
    return { schema, resolved: true }
  }
  if (!oasDoc) return { schema, resolved: false }

  const nameByRef = new Map<string, string>()
  const taken = new Set<string>()
  const definitions: AnyObject = {}
  const pending: { ref: string; name: string }[] = []
  let resolved = true

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rewrite = (node: any): any => {
    if (Array.isArray(node)) return node.map(rewrite)
    if (node === null || typeof node !== 'object') return node

    const out: AnyObject = {}
    for (const [key, value] of Object.entries(node)) {
      if (key === '$ref' && typeof value === 'string') {
        if (!value.startsWith('#/') || resolvePointer(oasDoc, value) === undefined) {
          resolved = false
          out[key] = value
          continue
        }
        let name = nameByRef.get(value)
        if (!name) {
          name = definitionNameFor(value, taken)
          nameByRef.set(value, name)
          pending.push({ ref: value, name })
        }
        out[key] = `#/${DEFINITIONS_KEY}/${encodeURIComponent(name)}`
      } else if (isDataKey(key)) {
        out[key] = value
      } else if (SCHEMA_MAP_KEYS.has(key) && value && typeof value === 'object') {
        out[key] = Object.fromEntries(
          Object.entries(value).map(([name, subSchema]) => [name, rewrite(subSchema)])
        )
      } else {
        out[key] = rewrite(value)
      }
    }
    return out
  }

  const root = rewrite(schema)
  while (pending.length > 0) {
    const { ref, name } = pending.shift() as { ref: string; name: string }
    definitions[name] = rewrite(resolvePointer(oasDoc, ref))
  }

  return {
    schema: { allOf: [root], [DEFINITIONS_KEY]: definitions },
    resolved
  }
}
