import traverse from 'neotraverse/legacy'
import { isDeepStrictEqual } from 'util'
import { resolvePointer } from './jsonPointer'
import { mapSchemaChildren } from './jsonSchemaKeywords'

type Schema = Record<string, unknown>

const isSchema = (value: unknown): value is Schema =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

// Scalars cannot contain nested fields that need closing.
const mayContainObject = (schema: Schema): boolean => {
  const types = Array.isArray(schema.type) ? schema.type : [schema.type]
  if (schema.type !== undefined) return types.includes('object') || types.includes('array')
  if ('const' in schema) return isSchema(schema.const) || Array.isArray(schema.const)
  return true
}

// Only delegate closure when no sibling can contribute fields at this scope.
const scopeKeywords = [
  'properties',
  'patternProperties',
  'required',
  '$ref',
  'allOf',
  'oneOf',
  'anyOf',
  'if',
  'then',
  'else',
  'not',
  'dependentSchemas',
  'dependencies',
  'dependentRequired',
  'additionalProperties',
  'unevaluatedProperties'
]

// anyOf permits several branches to match at once. Its fields must be
// collected at the enclosing scope rather than closing each branch.
const standaloneChoice = (node: Schema): boolean =>
  Array.isArray(node.oneOf) && scopeKeywords.every(key => key === 'oneOf' || !(key in node))

const transparentAllOf = (node: Schema): boolean =>
  Array.isArray(node.allOf) &&
  node.allOf.length === 1 &&
  scopeKeywords.every(key => key === 'allOf' || !(key in node))

// Add placeholders without replacing existing schemas or invoking prototype setters.
function addMissingKeys(value: unknown, keys: Set<string>): Schema {
  const result = isSchema(value) ? { ...value } : {}
  for (const key of keys)
    if (!Object.prototype.hasOwnProperty.call(result, key))
      Object.defineProperty(result, key, {
        value: {},
        enumerable: true,
        configurable: true,
        writable: true
      })
  return result
}

// Close only scopes whose fields can be determined locally. Composition
// members stay open at the current scope. Shared nested fields are preserved
// as written because several members may constrain the same value.
function closeObjects<T>(source: T, warn: (message: string) => void): T {
  if (!isSchema(source)) return source
  const root = source
  const references = new Map<string, string>()
  const pending: { target: Schema; name: string; raw: boolean; overlap: string[] }[] = []
  const definitions = isSchema(root.definitions) ? root.definitions : {}
  const taken = new Set(Object.keys(definitions))
  const warnings = new Set<string>()
  const warning = (message: string): void => {
    if (!warnings.has(message)) {
      warnings.add(message)
      warn(message)
    }
  }

  // Determine whether an alternative permits every object. References and
  // allOf members must all be open, including any siblings of a reference.
  const openObject = (node: unknown, seen = new Set<object>()): boolean => {
    if (node === true) return true
    if (!isSchema(node) || seen.has(node)) return false
    const visited = new Set(seen).add(node)
    if (
      node.type !== undefined &&
      !(Array.isArray(node.type) ? node.type.includes('object') : node.type === 'object')
    )
      return false
    if (typeof node.$ref === 'string' && !openObject(resolvePointer(root, node.$ref), visited))
      return false
    if (Array.isArray(node.allOf) && !node.allOf.every(child => openObject(child, visited)))
      return false
    if (
      node.additionalProperties !== undefined &&
      node.additionalProperties !== true &&
      !(isSchema(node.additionalProperties) && Object.keys(node.additionalProperties).length === 0)
    )
      return false
    if (isSchema(node.properties) && Object.keys(node.properties).length) return false
    if (isSchema(node.patternProperties) && Object.keys(node.patternProperties).length) return false
    return ![
      'required',
      'minProperties',
      'maxProperties',
      'propertyNames',
      'dependentSchemas',
      'dependencies',
      'dependentRequired',
      'unevaluatedProperties',
      'not',
      'if',
      'oneOf',
      'anyOf',
      'enum',
      'const'
    ].some(key => key in node)
  }

  const reference = (ref: string, raw: boolean, overlap: string[]): string => {
    const target = resolvePointer(root, ref)
    if (!isSchema(target)) return ref
    const key = JSON.stringify([ref, raw, overlap])
    const existing = references.get(key)
    if (existing) return existing
    let index = references.size
    const prefix = raw ? '__portman_original_' : '__portman_open_'
    let name = `${prefix}${index}`
    while (taken.has(name)) name = `${prefix}${++index}`
    taken.add(name)
    const pointer = `#/definitions/${name}`
    references.set(key, pointer)
    pending.push({ target, name, raw, overlap })
    return pointer
  }

  // Inspect only schemas applying to this instance. Never descend into
  // property schemas here, so recursive models cannot expand into groups.
  const scope = (
    node: Schema
  ): {
    properties: Set<string>
    patterns: Set<string>
    overlap: string[]
    map: boolean
    hasDeclarations: boolean
    unresolved: boolean
  } => {
    const properties = new Set<string>()
    const patterns = new Set<string>()
    const declarations = new Map<string, Set<Schema>>()
    const seen = new Set<Schema>()
    const predicates = new Set<Schema>()
    const pendingNodes: { node: unknown; predicate: boolean }[] = [{ node, predicate: false }]
    let map = false
    let hasDeclarations = false
    let unresolved = false
    while (pendingNodes.length) {
      const current = pendingNodes.pop()!
      const part = current.node
      const predicate = current.predicate
      const visited = predicate ? predicates : seen
      if (!isSchema(part) || visited.has(part)) continue
      visited.add(part)
      if (isSchema(part.properties)) {
        const entries = Object.entries(part.properties)
        if (!predicate && entries.length) hasDeclarations = true
        for (const [name, child] of entries) {
          properties.add(name)
          if (!predicate && isSchema(child) && mayContainObject(child)) {
            const schemas = declarations.get(name) || new Set<Schema>()
            schemas.add(child)
            declarations.set(name, schemas)
          }
        }
      }
      if (isSchema(part.patternProperties)) {
        const names = Object.keys(part.patternProperties)
        if (!predicate && names.length) hasDeclarations = true
        names.forEach(name => patterns.add(name))
      }
      if (!predicate && isSchema(part.additionalProperties)) map = true
      if (Array.isArray(part.required))
        for (const name of part.required) if (typeof name === 'string') properties.add(name)
      for (const keyword of ['dependentRequired', 'dependencies'])
        if (isSchema(part[keyword]))
          for (const [name, dependency] of Object.entries(part[keyword])) {
            properties.add(name)
            if (Array.isArray(dependency))
              for (const item of dependency) if (typeof item === 'string') properties.add(item)
          }
      const add = (child: unknown, isPredicate = predicate): void => {
        pendingNodes.push({ node: child, predicate: isPredicate })
      }
      if (typeof part.$ref === 'string') {
        const target = resolvePointer(root, part.$ref)
        if (target === undefined) unresolved = true
        else add(target)
      }
      for (const keyword of ['allOf', 'oneOf', 'anyOf'])
        if (Array.isArray(part[keyword])) part[keyword].forEach(child => add(child))
      // An unconstrained object alternative accepts arbitrary properties.
      // Closing its parent would reject valid matches for that alternative.
      if (Array.isArray(part.anyOf) && part.anyOf.some(child => openObject(child))) map = true
      add(part.if, true)
      add(part.then)
      add(part.else)
      for (const keyword of ['dependentSchemas', 'dependencies'])
        if (isSchema(part[keyword]))
          for (const child of Object.values(part[keyword])) if (isSchema(child)) add(child)
    }
    const overlap = [...declarations]
      .filter(([, schemas]) => {
        const [first, ...others] = schemas
        return others.some(schema => !isDeepStrictEqual(first, schema))
      })
      .map(([name]) => name)
      .sort()
    return { properties, patterns, overlap, map, hasDeclarations, unresolved }
  }

  const transform = (node: unknown, open = false, raw = false, overlap: string[] = []): unknown => {
    if (!isSchema(node)) return node
    const choice = !open && !raw && standaloneChoice(node)
    const delegate = !open && !raw && transparentAllOf(node)
    const declared =
      !open && !raw && !choice && !delegate && typeof node.$ref !== 'string'
        ? scope(node)
        : undefined
    const shared = declared?.overlap || overlap
    if (shared.length)
      warning(
        'Portman strict schema validation leaves overlapping property schemas open to avoid false failures.'
      )
    if (declared?.unresolved)
      warning('Portman strict schema validation leaves objects with unresolved references open.')
    const out = mapSchemaChildren(node, (child, key, name) => {
      const childRaw =
        raw ||
        ['if', 'not'].includes(key) ||
        (key === 'properties' && name !== undefined && shared.includes(name))
      const sameScope = [
        'allOf',
        'oneOf',
        'anyOf',
        'if',
        'then',
        'else',
        'not',
        'dependentSchemas',
        'dependencies'
      ].includes(key)
      const independent =
        (choice && ['oneOf', 'anyOf'].includes(key)) || (delegate && key === 'allOf')
      return transform(
        child,
        sameScope && !independent,
        childRaw,
        sameScope && !independent && !childRaw ? shared : []
      )
    })
    if (typeof node.$ref === 'string' && (open || raw))
      out.$ref = reference(node.$ref, raw, raw ? [] : overlap)

    // Tightening branches can turn an originally ambiguous oneOf into
    // exactly one match. Keep the original match count as an additional
    // constraint, including when the branches contain references.
    if (!raw && Array.isArray(node.oneOf)) {
      const original = transform({ oneOf: node.oneOf }, true, true)
      out.allOf = [...(Array.isArray(out.allOf) ? out.allOf : []), original]
    }

    if (!declared || declared.map || declared.unresolved || !declared.hasDeclarations) return out
    if (declared.properties.size)
      out.properties = addMissingKeys(out.properties, declared.properties)
    if (declared.patterns.size)
      out.patternProperties = addMissingKeys(out.patternProperties, declared.patterns)
    out.additionalProperties = false
    return out
  }

  const result = transform(root) as Schema
  const copies: Schema = {}
  for (let i = 0; i < pending.length; i++) {
    const { target, name, raw, overlap } = pending[i]
    copies[name] = transform(target, true, raw, overlap)
  }
  if (pending.length)
    result.definitions = { ...(isSchema(result.definitions) ? result.definitions : {}), ...copies }
  return result as T
}

// Keep maps and free-form objects open. Non-strict settings retain their
// existing behavior.
export function withAdditionalProperties<T>(
  schema: T,
  allowed: unknown,
  warn: (message: string) => void = message => console.warn(message)
): T {
  const result = JSON.parse(JSON.stringify(schema)) as T
  if (allowed === false) return closeObjects(result, warn)
  traverse(result).forEach(function (node) {
    const isObject =
      node?.type === 'object' || (Array.isArray(node?.type) && node.type.includes('object'))
    if (!isObject) return
    node.additionalProperties = allowed
    this.update(node)
  })
  return result
}
