import traverse from 'neotraverse/legacy'
import { resolvePointer } from './jsonPointer'
import { mapSchemaChildren } from './jsonSchemaKeywords'

type Schema = Record<string, unknown>

const isSchema = (value: unknown): value is Schema =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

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

const standaloneChoice = (node: Schema): boolean =>
  ['oneOf', 'anyOf'].filter(key => Array.isArray(node[key])).length === 1 &&
  scopeKeywords.every(key => key === 'oneOf' || key === 'anyOf' || !(key in node)) &&
  !('oneOf' in node && 'anyOf' in node)

const transparentAllOf = (node: Schema): boolean =>
  Array.isArray(node.allOf) &&
  node.allOf.length === 1 &&
  scopeKeywords.every(key => key === 'allOf' || !(key in node))

const transparentRef = (node: Schema): boolean =>
  typeof node.$ref === 'string' && scopeKeywords.every(key => key === '$ref' || !(key in node))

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

// Close objects where their declared properties are visible. Composition
// members stay open at the current scope, while predicates retain their
// original meaning. Nested response objects are still checked.
function closeObjects<T>(source: T): T {
  if (!isSchema(source)) return source
  const root = source
  const openRefs = new Map<string, string>()
  const rawRefs = new Map<string, string>()
  const pending: { target: unknown; name: string; raw: boolean }[] = []
  const definitions = isSchema(root.definitions) ? root.definitions : {}
  const taken = new Set(Object.keys(definitions))

  const shared = new WeakSet<Schema>()

  // Several composition members can constrain the same property. Keep
  // overlapping scopes open so independent constraints do not reject each
  // other's fields. This also applies through references.
  const ids = new WeakMap<Schema, number>()
  const visitedGroups = new Set<string>()
  let nextId = 0
  const inspectGroup = (group: Schema[]): void => {
    const id = (node: Schema): number => {
      if (!ids.has(node)) ids.set(node, nextId++)
      return ids.get(node)!
    }
    const key = [...new Set(group.map(id))].sort((a, b) => a - b).join(',')
    if (visitedGroups.has(key)) return
    visitedGroups.add(key)
    const seen = new Set<Schema>()
    const children = new Map<string, Set<Schema>>()
    const visit = (part: unknown): void => {
      if (!isSchema(part) || seen.has(part)) return
      seen.add(part)
      const independent = group.length === 1 && group[0] === part
      if (isSchema(part.properties))
        for (const [name, child] of Object.entries(part.properties)) {
          if (!isSchema(child)) continue
          const entries = children.get(name) || new Set<Schema>()
          entries.add(child)
          children.set(name, entries)
        }
      if (typeof part.$ref === 'string') {
        const target = resolvePointer(root, part.$ref)
        if (independent && transparentRef(part) && isSchema(target)) inspectGroup([target])
        else visit(target)
      }
      for (const keyword of ['allOf', 'oneOf', 'anyOf'])
        if (Array.isArray(part[keyword]))
          for (const child of part[keyword]) {
            if (
              independent &&
              isSchema(child) &&
              ((keyword === 'allOf' && transparentAllOf(part)) ||
                (keyword !== 'allOf' && standaloneChoice(part)))
            )
              inspectGroup([child])
            else visit(child)
          }
      for (const keyword of ['then', 'else']) visit(part[keyword])
      for (const keyword of ['dependentSchemas', 'dependencies'])
        if (isSchema(part[keyword])) Object.values(part[keyword]).forEach(visit)
    }
    group.forEach(visit)
    for (const entries of children.values()) {
      if (entries.size > 1) entries.forEach(child => shared.add(child))
      inspectGroup([...entries])
    }
    for (const part of seen) {
      for (const keyword of ['items', 'additionalProperties', 'contains'])
        if (isSchema(part[keyword])) inspectGroup([part[keyword]])
      for (const keyword of ['patternProperties', 'definitions', '$defs'])
        if (isSchema(part[keyword]))
          for (const child of Object.values(part[keyword]))
            if (isSchema(child)) inspectGroup([child])
      if (Array.isArray(part.prefixItems))
        for (const child of part.prefixItems) if (isSchema(child)) inspectGroup([child])
    }
  }
  inspectGroup([root])

  const reference = (ref: string, raw: boolean): string => {
    const target = resolvePointer(root, ref)
    if (!isSchema(target)) return ref
    const refs = raw ? rawRefs : openRefs
    const existing = refs.get(ref)
    if (existing) return existing
    let index = refs.size
    const prefix = raw ? '__portman_original_' : '__portman_open_'
    let name = `${prefix}${index}`
    while (taken.has(name)) name = `${prefix}${++index}`
    taken.add(name)
    const pointer = `#/definitions/${name}`
    refs.set(ref, pointer)
    pending.push({ target, name, raw })
    return pointer
  }

  const scope = (
    node: Schema,
    seen = new Set<Schema>()
  ): {
    properties: Set<string>
    patterns: Set<string>
    map: boolean
    hasDeclarations: boolean
  } => {
    const properties = new Set<string>()
    const patterns = new Set<string>()
    let map = false
    let hasDeclarations = false
    const predicates = new Set<Schema>()
    const visit = (part: unknown, predicate = false): void => {
      const visited = predicate ? predicates : seen
      if (!isSchema(part) || visited.has(part)) return
      visited.add(part)
      if (isSchema(part.properties)) {
        if (!predicate && Object.keys(part.properties).length) hasDeclarations = true
        Object.keys(part.properties).forEach(key => properties.add(key))
      }
      if (isSchema(part.patternProperties)) {
        if (!predicate && Object.keys(part.patternProperties).length) hasDeclarations = true
        Object.keys(part.patternProperties).forEach(key => patterns.add(key))
      }
      if (!predicate && isSchema(part.additionalProperties)) map = true
      // Collect the union of possible fields. Conditions and negations
      // must not be tightened as part of strict validation.
      if (Array.isArray(part.required))
        for (const key of part.required) if (typeof key === 'string') properties.add(key)
      if (typeof part.$ref === 'string') visit(resolvePointer(root, part.$ref), predicate)
      for (const key of ['allOf', 'oneOf', 'anyOf'])
        if (Array.isArray(part[key])) part[key].forEach(child => visit(child, predicate))
      visit(part.if, true)
      for (const key of ['then', 'else']) visit(part[key], predicate)
      for (const key of ['dependentSchemas', 'dependencies'])
        if (isSchema(part[key])) Object.values(part[key]).forEach(child => visit(child, predicate))
    }
    visit(node)
    return { properties, patterns, map, hasDeclarations }
  }

  const transform = (node: unknown, open = false, raw = false): unknown => {
    if (!isSchema(node)) return node
    open ||= shared.has(node)
    const choice = !open && !raw && standaloneChoice(node)
    const delegate = !open && !raw && transparentAllOf(node)
    const out = mapSchemaChildren(node, (child, key) =>
      transform(
        child,
        !(choice && ['oneOf', 'anyOf'].includes(key)) &&
          !(delegate && key === 'allOf') &&
          [
            'allOf',
            'oneOf',
            'anyOf',
            'if',
            'then',
            'else',
            'not',
            'dependentSchemas',
            'dependencies'
          ].includes(key),
        raw || ['if', 'not'].includes(key)
      )
    )
    if (typeof node.$ref === 'string' && (open || raw)) out.$ref = reference(node.$ref, raw)

    // Draft 7 validators ignore siblings of $ref. Its target is transformed
    // separately, or as an open copy when the reference is an allOf member.
    if (open || raw || choice || delegate || typeof node.$ref === 'string') return out
    const declared = scope(node)
    if (declared.map || !declared.hasDeclarations) return out

    if (declared.properties.size)
      out.properties = addMissingKeys(out.properties, declared.properties)
    if (declared.patterns.size)
      out.patternProperties = addMissingKeys(out.patternProperties, declared.patterns)
    out.additionalProperties = false
    return out
  }

  const result = transform(root) as Schema
  if (pending.length) {
    const copies: Schema = {}
    while (pending.length) {
      const { target, name, raw } = pending.shift()!
      copies[name] = transform(target, true, raw)
    }
    result.definitions = { ...(isSchema(result.definitions) ? result.definitions : {}), ...copies }
  }
  return result as T
}

// Keep maps and free-form objects open. Non-strict settings retain their
// existing behavior.
export function withAdditionalProperties<T>(schema: T, allowed: unknown): T {
  const result = JSON.parse(JSON.stringify(schema)) as T
  if (allowed === false) return closeObjects(result)
  traverse(result).forEach(function (node) {
    const isObject =
      node?.type === 'object' || (Array.isArray(node?.type) && node.type.includes('object'))
    if (!isObject) return
    node.additionalProperties = allowed
    this.update(node)
  })
  return result
}
