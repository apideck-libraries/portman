import {
  generateSafePattern,
  matchesSafePattern,
  MAX_EXAMPLE_LENGTH,
  parseSafePattern
} from './safePattern'

it.each([
  ['^[A-Z]{2}[0-9]{3}$', 'AA000'],
  ['^\\d{2}-\\w+$', '00-A'],
  ['^[a-zA-Z0-9_-]+$', 'A'],
  ['^a?b{2,4}$', 'bb'],
  ['^hello\\.world$', 'hello.world'],
  ['^(abc|def)$', 'abc'],
  ['^\\S+@\\S+$', 'A@A'],
  ['^[^\\s]+$', 'A'],
  ['^.+$', 'A'],
  ['^(?:EUR|USD)$', 'EUR'],
  ['^\\W\\D$', '-A'],
  ['^[^A-Z0-9]+$', 'a'],
  ['^prefix(?:one|two)suffix$', 'prefixonesuffix']
])('generates a bounded candidate for %s', (pattern, expected) => {
  const tokens = parseSafePattern(pattern)
  expect(tokens).toBeDefined()
  const value = generateSafePattern(tokens!, 0, MAX_EXAMPLE_LENGTH)
  expect(value).toBe(expected)
  expect(matchesSafePattern(tokens!, value!)).toBe(true)
})

it.each([
  '^(a+)+b$',
  '^(a|aa)+$',
  '(?=a)a',
  '^(a(b|c))$',
  '^(?:a|b)+$',
  '^(a|b){2}$',
  '^(?<=a)b$',
  '^(a)\\1$',
  '^(a|b)(a|b)(a|b)(a|b)(a|b)$',
  '^(a|)$',
  '^(a|+b)$',
  '^(a|b)(?=c)c$',
  '^[^a',
  '^\\1$',
  '^a{99999}$',
  '^a{4097}$',
  '^a{4,2}$',
  'a'.repeat(513),
  'a'.repeat(129)
])('rejects unsupported or oversized pattern %s', pattern => {
  expect(parseSafePattern(pattern)).toBeUndefined()
})

it('matches only supported alternatives and negated classes', () => {
  const tokens = parseSafePattern('^(?:EUR|USD)-[^\\s]+$')!
  expect(matchesSafePattern(tokens, 'EUR-A')).toBe(true)
  expect(matchesSafePattern(tokens, 'USD-B')).toBe(true)
  expect(matchesSafePattern(tokens, 'GBP-A')).toBe(false)
  expect(matchesSafePattern(tokens, 'EUR- ')).toBe(false)
  expect(generateSafePattern(parseSafePattern('^(a|bbb)$')!, 3, 3)).toBe('bbb')
  expect(generateSafePattern(parseSafePattern('^.+$')!, 5000, 10000)).toBeUndefined()
})

it('matches adjacent repetitions without backtracking', () => {
  const tokens = parseSafePattern('^a+a+b$')!
  expect(matchesSafePattern(tokens, 'a'.repeat(4095) + 'b')).toBe(true)
  expect(matchesSafePattern(tokens, 'a'.repeat(4096))).toBe(false)
  expect(matchesSafePattern(tokens, 'a'.repeat(4096) + 'b')).toBe(false)
})

it('honors length limits when generating candidates', () => {
  const tokens = parseSafePattern('^[A-Z]+$')!
  expect(generateSafePattern(tokens, 4, 4)).toBe('AAAA')
  expect(generateSafePattern(tokens, 4097, 4096)).toBeUndefined()
  expect(generateSafePattern(parseSafePattern('^a{3}$')!, 0, 2)).toBeUndefined()
})

it.each([
  ['^(\\+1)?\\d{10}$', '+10000000000'],
  ['^(?:EUR|USD)?[0-9]{2}$', 'EUR00'],
  ['^.*$', 'A'],
  ['^a?$', 'a'],
  ['^a{0}$', '']
])('prefers a bounded nonempty example when possible for %s', (pattern, expected) => {
  const tokens = parseSafePattern(pattern)
  expect(tokens).toBeDefined()
  const value = generateSafePattern(tokens!, 0, MAX_EXAMPLE_LENGTH)
  expect(value).toBe(expected)
  expect(matchesSafePattern(tokens!, value!)).toBe(true)
})

it.each(['^(a+)?+$', '^(a(b))?$', '^(a)\\1$', '^(?=a)?a$', '^(a){1,2}$'])(
  'rejects unsafe quantified groups %s',
  pattern => expect(parseSafePattern(pattern)).toBeUndefined()
)
