import traverse from 'neotraverse/legacy'

// Keep maps, free-form objects and allOf members open in strict mode.
export function withAdditionalProperties<T>(schema: T, allowed: unknown): T {
  const result = JSON.parse(JSON.stringify(schema))
  traverse(result).forEach(function (node) {
    const isObject =
      node?.type === 'object' || (Array.isArray(node?.type) && node.type.includes('object'))
    if (!isObject) return
    if (allowed !== false) {
      node.additionalProperties = allowed
      this.update(node)
      return
    }
    const declaresProperties =
      node.properties &&
      typeof node.properties === 'object' &&
      Object.keys(node.properties).length > 0
    const isAllOfMember = this.parent?.key === 'allOf'
    const isMap =
      node.additionalProperties !== null && typeof node.additionalProperties === 'object'
    if (!declaresProperties || isMap || isAllOfMember) return
    node.additionalProperties = false
    this.update(node)
  })
  return result as T
}
