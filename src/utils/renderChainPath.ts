/**
 * Splits a property path on dots that appear outside of bracket expressions and quoted strings.
 * @param path the path definition (example: jsonData["user.name"].id)
 */
const splitPathByDot = (path: string): string[] => {
  const parts: string[] = []
  let current = ''
  let bracketDepth = 0
  let quote: string | null = null

  for (let i = 0; i < path.length; i++) {
    const ch = path[i]

    if (quote) {
      current += ch
      if (ch === '\\' && i + 1 < path.length) {
        current += path[++i]
      } else if (ch === quote) {
        quote = null
      }
      continue
    }

    if (ch === '"' || ch === "'") {
      quote = ch
      current += ch
      continue
    }

    if (ch === '[') {
      bracketDepth++
      current += ch
      continue
    }

    if (ch === ']' && bracketDepth > 0) {
      bracketDepth--
      current += ch
      continue
    }

    if (ch === '.' && bracketDepth === 0) {
      parts.push(current)
      current = ''
      continue
    }

    current += ch
  }

  parts.push(current)
  return parts
}

/**
 * Splits a single dot-segment into plain identifier chunks and bracketed chunks (e.g. data[0]['a.b']).
 */
const tokenizeSegment = (segment: string): string[] => {
  const tokens: string[] = []
  let current = ''
  let bracketDepth = 0
  let quote: string | null = null

  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i]

    if (quote) {
      current += ch
      if (ch === '\\' && i + 1 < segment.length) {
        current += segment[++i]
      } else if (ch === quote) {
        quote = null
      }
      continue
    }

    if (ch === '"' || ch === "'") {
      quote = ch
      current += ch
      continue
    }

    if (ch === '[') {
      if (bracketDepth === 0 && current) {
        tokens.push(current)
        current = ''
      }
      bracketDepth++
      current += ch
      continue
    }

    if (ch === ']' && bracketDepth > 0) {
      bracketDepth--
      current += ch
      if (bracketDepth === 0) {
        tokens.push(current)
        current = ''
      }
      continue
    }

    current += ch
  }

  if (current) {
    tokens.push(current)
  }

  return tokens
}

/**
 * Converts a bracket-safe path to optional chaining without altering characters inside quotes.
 */
const applyOptionalChaining = (safePath: string): string => {
  let result = ''
  let quote: string | null = null

  for (let i = 0; i < safePath.length; i++) {
    const ch = safePath[i]

    if (quote) {
      result += ch
      if (ch === '\\' && i + 1 < safePath.length) {
        result += safePath[++i]
      } else if (ch === quote) {
        quote = null
      }
      continue
    }

    if (ch === '"' || ch === "'") {
      quote = ch
      result += ch
      continue
    }

    if (ch === '.') {
      if (!result.endsWith('?.')) {
        result += '?.'
      }
      continue
    }

    if (ch === '[') {
      if (!result.endsWith('?.')) {
        result += '?.['
      } else {
        result += '['
      }
      continue
    }

    result += ch
  }

  return result
}

/**
 * Method to render a safe, optional chained path notation
 * @param path the path definition (example: website[0].url)
 * @param legacyMode force Portman to render the full path
 */
export const renderChainPath = (path: string, legacyMode = false): string => {
  // Get Node version
  const m = process.version.match(/(\d+)\.(\d+)\.(\d+)/) || ['10.0.0', '10']
  const [major] = m.slice(1).map(_ => parseInt(_))

  if (major < 14 || legacyMode) {
    // Optional chaining is only supported from Node version 14, for lower versions we will return the less safe path
    return renderSafeFullPath(path)
  }

  // Convert path to safe path
  const safePath = renderBracketPath(path)

  // Transform safe path to optional chained path
  return applyOptionalChaining(safePath)
}

export const detectUnsafeCharacters = (path: string): boolean => {
  if (!path) return false

  // If path is wrapped in quotes already, it's safe/handled
  if (
    (path.startsWith("'") && path.endsWith("'")) ||
    (path.startsWith('"') && path.endsWith('"'))
  ) {
    return false
  }

  // Check if a segment is a valid JS identifier (/^[A-Za-z_$][\w$]*$/)
  const isValidIdentifier = (str: string): boolean => {
    return /^[A-Za-z_$][\w$]*$/.test(str)
  }

  // Detect if the path is wrapped in brackets
  if (path.startsWith('[') && path.endsWith(']')) {
    const inner = path.slice(1, -1)
    if (
      (inner.startsWith("'") && inner.endsWith("'")) ||
      (inner.startsWith('"') && inner.endsWith('"')) ||
      /^\d+$/.test(inner) ||
      inner === '*'
    ) {
      return false
    }
    return !isValidIdentifier(inner)
  }

  if (/^\d+$/.test(path) || path === '*') {
    return false
  }

  return !isValidIdentifier(path)
}

export const renderSafeFullPath = (path: string): string => {
  // Convert path to safe path
  const safePath = renderBracketPath(path)

  const s = splitPathByDot(safePath)
  if (s.length === 1) {
    return safePath
  }

  let newPath = ``
  for (let index = 0; index < s.length; index++) {
    const nextPath = s.slice(0, index + 1)
    newPath += `${nextPath.join('.')} && `
  }
  return `${newPath.slice(0, -4)}`
}

export const renderBracketPath = (path: string): string => {
  if (path === '.') return '.'

  const parts = splitPathByDot(path).filter((part, idx, arr) => {
    // Strip trailing empty segment from paths like "jsonData."
    return !(idx === arr.length - 1 && part === '')
  })

  if (parts.length === 0) return ''

  let result = ''

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    if (!part) continue

    const subParts = tokenizeSegment(part)

    for (let j = 0; j < subParts.length; j++) {
      const sub = subParts[j]

      if (sub.startsWith('[') && sub.endsWith(']')) {
        if (j === 0 && i > 0 && result && !result.endsWith('.')) {
          result += '.'
        }
        result += sub
      } else if (detectUnsafeCharacters(sub)) {
        if (result.endsWith('.')) {
          result = result.slice(0, -1)
        }
        result += `["${sub}"]`
      } else {
        if (result && !result.endsWith('.')) {
          result += '.'
        }
        result += sub
      }
    }
  }

  return result
}

export const sanitizeKeyForVar = (key: string): string => {
  // Remove any character that is not a letter, digit, underscore, or dollar sign.
  return key.replace(/[^a-zA-Z0-9_$]/g, '_')
}
