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
  return safePath
    .replace(/\.(?=[^?.])/g, '?.')
    .replace(/\[/g, '?.[')
    .replace(/\?\.\?\.+/g, '?.')
}

export const detectUnsafeCharacters = (segment: string): boolean => {
  if (!segment) return false
  // If segment is already wrapped in quotes or is a pure number/array index, it's safe
  if (
    (segment.startsWith("'") && segment.endsWith("'")) ||
    (segment.startsWith('"') && segment.endsWith('"')) ||
    /^\d+$/.test(segment) ||
    segment === '*'
  ) {
    return false
  }

  // Check if segment is a valid JS identifier (/^[A-Za-z_$][\w$]*$/)
  const isValidIdentifier = (str: string): boolean => {
    return /^[A-Za-z_$][\w$]*$/.test(str)
  }

  return !isValidIdentifier(segment)
}

export const renderSafeFullPath = (path: string): string => {
  // Convert path to safe path
  const safePath = renderBracketPath(path)

  const s = safePath.split('.')
  if (s.length === 1) {
    if (detectUnsafeCharacters(safePath)) {
      return `['${safePath}']`
    }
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
  // Handle leading/root cases
  if (path === '.') return '.'

  let cleanPath = path
  let hasJsonDataPrefix = false
  if (cleanPath.startsWith('jsonData.')) {
    hasJsonDataPrefix = true
    cleanPath = cleanPath.replace('jsonData.', '')
  }

  // Handle already-quoted root or bracketed parts containing dots
  if (
    (cleanPath.startsWith("'") && cleanPath.endsWith("'")) ||
    (cleanPath.startsWith('"') && cleanPath.endsWith('"'))
  ) {
    return hasJsonDataPrefix ? `jsonData[${cleanPath}]` : `[${cleanPath}]`
  }

  const parts = cleanPath.split('.')
  let result = ''

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]

    // Handle parts that contain brackets, e.g., data[0].name or data[0]['hydra:member'] or [0].id
    const subParts = part.split(/(\[.*?\])/g).filter(Boolean)

    for (let j = 0; j < subParts.length; j++) {
      const sub = subParts[j]

      if (sub.startsWith('[') && sub.endsWith(']')) {
        if (result.endsWith('.')) {
          result = result.slice(0, -1)
        }
        // Inside brackets
        const inner = sub.slice(1, -1)
        if (
          (inner.startsWith("'") && inner.endsWith("'")) ||
          (inner.startsWith('"') && inner.endsWith('"'))
        ) {
          result += sub
        } else if (/^\d+$/.test(inner) || inner === '*') {
          result += sub
        } else {
          // Unquoted property inside brackets (e.g. [hydra:totalItems] or [first name])
          result += `["${inner}"]`
        }
      } else {
        // Dotted property segment
        if (detectUnsafeCharacters(sub)) {
          if (result.endsWith('.')) {
            result = result.slice(0, -1)
          }
          result += `["${sub}"]`
        } else {
          if (result && !result.endsWith('[') && !result.endsWith('.')) {
            result += '.'
          }
          result += sub
        }
      }
    }

    if (i < parts.length - 1) {
      if (!result.endsWith('.')) {
        result += '.'
      }
    }
  }

  if (hasJsonDataPrefix) {
    return `jsonData.${result}`
  }

  return result
}

export const sanitizeKeyForVar = (key: string): string => {
  // Remove any character that is not a letter, digit, underscore, or dollar sign.
  return key.replace(/[^a-zA-Z0-9_$]/g, '_')
}
