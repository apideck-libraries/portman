// Resolve a local JSON Pointer, including URI fragment and pointer escapes.
export function resolvePointer(doc: unknown, ref: string): unknown {
  if (ref === '#') return doc
  if (!ref.startsWith('#/')) return undefined
  let tokens: string[]
  try {
    tokens = ref
      .slice(2)
      .split('/')
      .map(token => decodeURIComponent(token).replace(/~1/g, '/').replace(/~0/g, '~'))
  } catch {
    return undefined
  }
  let node: unknown = doc
  for (const token of tokens) {
    if (
      node === null ||
      typeof node !== 'object' ||
      !Object.prototype.hasOwnProperty.call(node, token)
    )
      return undefined
    node = (node as Record<string, unknown>)[token]
  }
  return node
}

// Keep the original value when a reference is missing or cyclic.
export function resolveLocalRef<T>(value: T, doc?: unknown): T {
  let current: any = value
  const seen = new Set<string>()
  while (doc && current && typeof current === 'object' && typeof current.$ref === 'string') {
    const ref = current.$ref as string
    if (seen.has(ref)) return value
    seen.add(ref)
    const target = resolvePointer(doc, ref)
    if (target === undefined) return value
    current = target
  }
  return current as T
}
