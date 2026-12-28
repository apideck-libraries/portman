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

// Close each object at the scope where all of its allOf properties are visible.
// A reference used as an allOf member needs an open copy at that scope. Its
// nested properties still refer to the normal, closed definitions.
function closeObjects<T>(source: T): T {
  if (!isSchema(source)) return source
  const root = source
  const openRefs = new Map<string, string>()
  const pending: { target: unknown; name: string }[] = []
  const definitions = isSchema(root.definitions) ? root.definitions : {}
  const taken = new Set(Object.keys(definitions))

  const openReference = (ref: string): string => {
    const target = resolvePointer(root, ref)
    if (!isSchema(target)) return ref
    const existing = openRefs.get(ref)
    if (existing) return existing
    let index = openRefs.size
    let name = `__portman_open_${index}`
    while (taken.has(name)) name = `__portman_open_${++index}`
    taken.add(name)
    const pointer = `#/definitions/${name}`
    openRefs.set(ref, pointer)
    pending.push({ target, name })
    return pointer
  }

  const scope = (
    node: Schema,
    seen = new Set<Schema>()
  ): {
    properties: Set<string>
    patterns: Set<string>
    map: boolean
    conditional: boolean
  } => {
    const properties = new Set<string>()
    const patterns = new Set<string>()
    let map = false
    let conditional = false
    const visit = (part: unknown): void => {
      if (!isSchema(part) || seen.has(part)) return
      seen.add(part)
      if (isSchema(part.properties))
        Object.keys(part.properties).forEach(key => properties.add(key))
      if (isSchema(part.patternProperties))
        Object.keys(part.patternProperties).forEach(key => patterns.add(key))
      if (isSchema(part.additionalProperties)) map = true
      // These schemas apply to the same instance, but their properties can
      // depend on which branch matches. Closing a static list can reject
      // valid responses. Leave this scope open and still close child objects.
      if (
        ['oneOf', 'anyOf', 'if', 'then', 'else', 'not', 'dependentSchemas'].some(
          key => part[key] !== undefined
        ) ||
        (isSchema(part.dependencies) && Object.values(part.dependencies).some(isSchema))
      )
        conditional = true
      if (typeof part.$ref === 'string') visit(resolvePointer(root, part.$ref))
      if (Array.isArray(part.allOf)) part.allOf.forEach(visit)
    }
    visit(node)
    return { properties, patterns, map, conditional }
  }

  const transform = (node: unknown, open = false): unknown => {
    if (!isSchema(node)) return node
    const out: Schema = { ...node }
    for (const [key, value] of Object.entries(node)) {
      if (key === '$ref' && open && typeof value === 'string') {
        out[key] = openReference(value)
      } else if (schemaMaps.has(key) && isSchema(value)) {
        out[key] = Object.fromEntries(
          Object.entries(value).map(([name, child]) => [
            name,
            transform(child, key === 'dependentSchemas')
          ])
        )
      } else if ((schemaArrays.has(key) || key === 'items') && Array.isArray(value)) {
        out[key] = value.map(child => transform(child, ['allOf', 'oneOf', 'anyOf'].includes(key)))
      } else if (schemaValues.has(key)) {
        out[key] = transform(value, ['if', 'then', 'else', 'not'].includes(key))
      } else if (key === 'dependencies' && isSchema(value)) {
        out[key] = Object.fromEntries(
          Object.entries(value).map(([name, child]) => [
            name,
            Array.isArray(child) ? child : transform(child, true)
          ])
        )
      }
    }

    // Draft 7 validators ignore siblings of $ref. Its target is transformed
    // separately, or as an open copy when the reference is an allOf member.
    if (open || typeof node.$ref === 'string') return out
    const declared = scope(node)
    if (
      declared.map ||
      declared.conditional ||
      (!declared.properties.size && !declared.patterns.size)
    )
      return out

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
      const { target, name } = pending.shift()!
      copies[name] = transform(target, true)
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
