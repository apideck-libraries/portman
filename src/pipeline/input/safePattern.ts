// A deliberately small subset of JSON Schema regular expressions. Patterns are
// parsed as data and are never passed to the JavaScript regular expression engine.
export const MAX_EXAMPLE_LENGTH = 4096
const MAX_PATTERN_LENGTH = 512
const MAX_TOKENS = 128
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'
const digits = '0123456789'
const word = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_'

type Token = { characters: string; min: number; max: number }

function escapedCharacter(char: string): string | undefined {
  if (!char) return undefined
  if (char === 'd') return digits
  if (char === 'w') return word
  if ('\\.^$|?*+()[]{}-/'.includes(char)) return char
  return undefined
}

function characterClass(
  source: string,
  start: number
): { characters: string; end: number } | undefined {
  const end = source.indexOf(']', start + 1)
  if (end < 0 || source[start + 1] === '^' || end === start + 1) return undefined
  let characters = ''
  const read = (index: number): { value: string; next: number } | undefined => {
    const char = source[index]
    if (
      !char ||
      index >= end ||
      char === '[' ||
      char.charCodeAt(0) < 32 ||
      char.charCodeAt(0) > 126
    )
      return undefined
    if (char === '\\') {
      const value = escapedCharacter(source[index + 1] || '')
      return value && index + 1 < end ? { value, next: index + 2 } : undefined
    }
    return { value: char, next: index + 1 }
  }
  for (let i = start + 1; i < end;) {
    const first = read(i)
    if (!first) return undefined
    i = first.next
    if (source[i] === '-' && i + 1 < end) {
      const last = read(i + 1)
      if (!last || first.value.length !== 1 || last.value.length !== 1) return undefined
      const from = first.value.charCodeAt(0)
      const to = last.value.charCodeAt(0)
      if (from < 32 || to > 126 || from > to) return undefined
      for (let code = from; code <= to; code++) characters += String.fromCharCode(code)
      i = last.next
    } else characters += first.value
  }
  return characters ? { characters, end } : undefined
}

export function parseSafePattern(pattern: string): Token[] | undefined {
  if (typeof pattern !== 'string' || pattern.length > MAX_PATTERN_LENGTH) return undefined
  let i = pattern.startsWith('^') ? 1 : 0
  const tokens: Token[] = []
  while (i < pattern.length) {
    if (pattern[i] === '$' && i === pattern.length - 1) break
    if (tokens.length >= MAX_TOKENS) return undefined
    const char = pattern[i++]
    let characters: string | undefined
    if (char === '[') {
      const group = characterClass(pattern, i - 1)
      if (!group) return undefined
      characters = group.characters
      i = group.end + 1
    } else if (char === '\\') {
      characters = escapedCharacter(pattern[i++] || '')
    } else {
      if ('().|^$*+?{}]'.includes(char) || char.charCodeAt(0) < 32 || char.charCodeAt(0) > 126)
        return undefined
      characters = char
    }
    if (!characters) return undefined
    let min = 1
    let max = 1
    if (pattern[i] === '+' || pattern[i] === '*' || pattern[i] === '?') {
      const quantifier = pattern[i++]
      min = quantifier === '+' ? 1 : 0
      max = quantifier === '?' ? 1 : MAX_EXAMPLE_LENGTH
    } else if (pattern[i] === '{') {
      const match = /^\{(\d{1,4})(?:,(\d{0,4}))?\}/.exec(pattern.slice(i))
      if (!match) return undefined
      min = Number(match[1])
      max = match[2] === undefined ? min : match[2] === '' ? MAX_EXAMPLE_LENGTH : Number(match[2])
      if (min > max || max > MAX_EXAMPLE_LENGTH) return undefined
      i += match[0].length
    }
    tokens.push({ characters, min, max })
  }
  return tokens
}

// Match a complete candidate in O(tokens * length), including adjacent repetitions.
export function matchesSafePattern(tokens: Token[], value: string): boolean {
  if (value.length > MAX_EXAMPLE_LENGTH) return false
  let previous = new Uint8Array(value.length + 1)
  previous[0] = 1
  for (const token of tokens) {
    const prefix = new Uint32Array(value.length + 2)
    for (let j = 0; j <= value.length; j++) prefix[j + 1] = prefix[j] + previous[j]
    const next = new Uint8Array(value.length + 1)
    let lastInvalid = -1
    for (let j = 0; j <= value.length; j++) {
      if (j > 0 && !token.characters.includes(value[j - 1])) lastInvalid = j - 1
      const lower = Math.max(0, j - token.max, lastInvalid + 1)
      const upper = j - token.min
      if (upper >= lower && prefix[upper + 1] > prefix[lower]) next[j] = 1
    }
    previous = next
  }
  return previous[value.length] === 1
}

export function generateSafePattern(
  tokens: Token[],
  minLength: number,
  maxLength: number
): string | undefined {
  const counts = tokens.map(token => token.min)
  let length = counts.reduce((sum, count) => sum + count, 0)
  if (length > maxLength) return undefined
  for (let i = 0; i < tokens.length && length < minLength; i++) {
    const extra = Math.min(tokens[i].max - counts[i], minLength - length)
    counts[i] += extra
    length += extra
  }
  if (length < minLength || length > maxLength) return undefined
  return tokens
    .map((token, i) => {
      const character =
        Array.from(alphabet).find(c => token.characters.includes(c)) || token.characters[0]
      return character.repeat(counts[i])
    })
    .join('')
}
