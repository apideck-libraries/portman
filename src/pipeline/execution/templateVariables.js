const { rawJsonTemplate } = require('../utils/jsonTemplateSyntax')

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
  if (typeof value === 'string') {
    // Match the serializer's unquoted JSON value semantics for an entire
    // triple-brace value, retaining numbers, booleans, null and objects.
    const raw = /^\{\{\{([^{}]+)\}\}\}$/.exec(value)
    if (raw) {
      const resolved = interpolate('{{' + raw[1] + '}}', variables)
      try {
        return JSON.parse(resolved)
      } catch {
        throw new Error('Raw JSON variable is not valid JSON: ' + raw[1])
      }
    }
    return interpolate(rawJsonTemplate(value), variables)
  }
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
