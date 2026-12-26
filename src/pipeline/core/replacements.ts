import type { PortmanCollection } from './model'

type Replacement = { searchFor: string; replaceWith: string }

export function orderedReplacements(collection: PortmanCollection): Replacement[] {
  return [
    ...(collection.metadata.rawReplacements || []),
    ...(collection.metadata.replacements || [])
  ]
}

export function replaceText(text: string, rules: Replacement[]): string {
  for (const { searchFor, replaceWith } of rules)
    if (searchFor) text = text.split(searchFor).join(replaceWith)
  return text
}

export function replaceValues<T>(value: T, rules: Replacement[]): T {
  if (typeof value === 'string') return replaceText(value, rules) as T
  if (Array.isArray(value)) return value.map(entry => replaceValues(entry, rules)) as T
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, replaceValues(entry, rules)])
    ) as T
  return value
}
