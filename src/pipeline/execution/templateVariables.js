// Shared by the HTTP serializer and native scripts so templates resolve identically.
function variableText(value) {
  return typeof value === 'string' ? value : (JSON.stringify(value) ?? '')
}

function interpolate(value, variables, allowMissing = false) {
  let result = String(value)
  for (let i = 0; i < 10; i++) {
    if (!/\{\{[^{}]+\}\}/.test(result)) return result
    result = result.replace(/\{\{([^{}]+)\}\}/g, (_match, name) => {
      if (!Object.prototype.hasOwnProperty.call(variables, name)) {
        if (allowMissing) return '{{' + name + '}}'
        throw new Error('Unresolved variable: ' + name)
      }
      return variableText(variables[name])
    })
  }
  if (!allowMissing && /\{\{[^{}]+\}\}/.test(result))
    throw new Error('Variable interpolation cycle')
  return result
}

function resolveValue(value, variables, seen = new Set()) {
  if (typeof value === 'string') return interpolate(value, variables)
  if (value === null || typeof value !== 'object') return value
  if (seen.has(value)) throw new Error('Cannot resolve a circular value')
  seen.add(value)
  try {
    if (Array.isArray(value)) return value.map(entry => resolveValue(entry, variables, seen))
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        interpolate(key, variables),
        resolveValue(entry, variables, seen)
      ])
    )
  } finally {
    seen.delete(value)
  }
}

module.exports = { variableText, interpolate, resolveValue }
