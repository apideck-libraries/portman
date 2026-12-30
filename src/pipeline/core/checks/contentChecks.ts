import type { ResponseBodyTest, ResponseHeaderTest } from '../../../types'
import type { PortmanOperation, ValueCheck } from '../model'

function valueCheck(test: any): ValueCheck {
  const check: ValueCheck = { exists: !test.notExist }
  if ('value' in test) check.equals = test.value
  if ('contains' in test) check.contains = test.contains
  if ('oneOf' in test) check.oneOf = test.oneOf
  for (const key of ['length', 'minLength', 'maxLength'] as const) {
    if (test[key] !== undefined) check[key] = test[key]
  }
  if (test.assert) check.custom = test.assert
  return check
}

export function contentAssertions(
  op: PortmanOperation,
  test: ResponseBodyTest | ResponseHeaderTest,
  target: 'body' | 'header'
): void {
  const key = test.key
  const label =
    target === 'body' && key === '.'
      ? 'ROOT'
      : target === 'body' && key.includes('[*].') && test.value !== undefined
        ? key.split('[*].').slice(1).join('.')
        : key
  const checks: { name: string; check: ValueCheck }[] = []
  checks.push({
    name:
      target === 'body'
        ? "Content check if '" + label + "' " + (test.notExist ? 'not exists' : 'exists')
        : 'Response header ' + key + ' ' + (test.notExist ? 'does not exists' : 'is present'),
    check: { exists: !test.notExist }
  })
  const subject = target === 'body' ? "'" + label + "'" : "header value for '" + key + "'"
  const value = valueCheck(test)
  if ('equals' in value) {
    const name = target === 'body' ? 'value for ' + subject : subject
    checks.push({
      name: 'Content check if ' + name + " matches '" + String(value.equals) + "'",
      check: { equals: value.equals }
    })
  }
  if (value.contains !== undefined) {
    const name = target === 'body' ? 'value for ' + subject : subject
    checks.push({
      name: 'Content check if ' + name + " contains '" + value.contains + "'",
      check: { contains: value.contains }
    })
  }
  if (value.oneOf) {
    const name = target === 'body' ? 'value for ' + subject : subject
    checks.push({
      name: 'Content check if ' + name + " is matching one of: '" + String(value.oneOf) + "'",
      check: { oneOf: value.oneOf }
    })
  }
  for (const [field, description] of [
    ['length', 'a length'],
    ['minLength', 'a minimum length'],
    ['maxLength', 'a maximum length']
  ] as const) {
    if (value[field] !== undefined) {
      const name = target === 'body' ? 'value of ' + subject : "header value of '" + key + "'"
      checks.push({
        name: 'Content check if ' + name + ' has ' + description + " of '" + value[field] + "'",
        check: { [field]: value[field] }
      })
    }
  }
  if (value.custom) {
    const clean = value.custom
      .replace(/\.\./g, '.')
      .replace(/^\.|\.$/g, '')
      .replace(/'/g, '"')
      .replace(/"/g, "'")
    const name = target === 'body' ? 'value for ' + subject : subject
    checks.push({
      name: 'Content check if ' + name + " '" + clean + "'",
      check: { custom: value.custom }
    })
  }
  for (const [index, { name, check }] of checks.entries()) {
    op.assertions.push(
      target === 'body'
        ? {
            type: 'body',
            name,
            path: key,
            check,
            ...(index ? { whenPresent: true } : {}),
            ...(key.includes('[*]') && test.value !== undefined ? { match: test.value } : {})
          }
        : { type: 'header', name, header: key, check }
    )
  }
}
