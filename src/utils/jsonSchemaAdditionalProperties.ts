import traverse from 'neotraverse/legacy'
import { resolvePointer } from './jsonPointer'

type Schema = Record<string, unknown>

const isSchema = (value: unknown): value is Schema =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const schemaMaps = new Set([
  'properties',
  'patternProperties',
  'definitions',
  '$defs',
  'dependentSchemas'
])
const schemaArrays = new Set(['allOf', 'anyOf', 'oneOf', 'prefixItems'])
const schemaValues = new Set([
  'items',
  'additionalProperties',
  'additionalItems',
  'contains',
  'not',
  'if',
  'then',
  'else',
  'propertyNames',
  'unevaluatedProperties',
  'unevaluatedItems',
  'contentSchema'
])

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
      if (isSchema(part.properties))
        for (const [name, child] of Object.entries(part.properties)) {
          if (!isSchema(child)) continue
          const entries = children.get(name) || new Set<Schema>()
          entries.add(child)
          children.set(name, entries)
        }
      if (typeof part.$ref === 'string') visit(resolvePointer(root, part.$ref))
      for (const keyword of ['allOf', 'oneOf', 'anyOf'])
        if (Array.isArray(part[keyword])) part[keyword].forEach(visit)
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
    const out: Schema = { ...node }
    for (const [key, value] of Object.entries(node)) {
      if (key === '$ref' && (open || raw) && typeof value === 'string') {
        out[key] = reference(value, raw)
      } else if (schemaMaps.has(key) && isSchema(value)) {
        out[key] = Object.fromEntries(
          Object.entries(value).map(([name, child]) => [
            name,
            transform(child, key === 'dependentSchemas', raw)
          ])
        )
      } else if ((schemaArrays.has(key) || key === 'items') && Array.isArray(value)) {
        out[key] = value.map(child =>
          transform(child, ['allOf', 'oneOf', 'anyOf'].includes(key), raw)
        )
      } else if (schemaValues.has(key)) {
        out[key] = transform(
          value,
          ['if', 'then', 'else', 'not'].includes(key),
          raw || ['if', 'not'].includes(key)
        )
      } else if (key === 'dependencies' && isSchema(value)) {
        out[key] = Object.fromEntries(
          Object.entries(value).map(([name, child]) => [
            name,
            Array.isArray(child) ? child : transform(child, true, raw)
          ])
        )
      }
    }

    // Draft 7 validators ignore siblings of $ref. Its target is transformed
    // separately, or as an open copy when the reference is an allOf member.
    if (open || raw || typeof node.$ref === 'string') return out
    const declared = scope(node)
    if (declared.map || !declared.hasDeclarations) return out

    const properties = isSchema(out.properties) ? { ...out.properties } : {}
    for (const name of declared.properties)
      if (!Object.prototype.hasOwnProperty.call(properties, name))
        Object.defineProperty(properties, name, {
          value: {},
          enumerable: true,
          configurable: true,
          writable: true
        })
    if (declared.properties.size) out.properties = properties
    if (declared.patterns.size) {
      const patterns = isSchema(out.patternProperties) ? { ...out.patternProperties } : {}
      for (const name of declared.patterns)
        if (!Object.prototype.hasOwnProperty.call(patterns, name))
          Object.defineProperty(patterns, name, {
            value: {},
            enumerable: true,
            configurable: true,
            writable: true
          })
      out.patternProperties = patterns
    }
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
