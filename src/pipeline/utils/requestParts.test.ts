import {
  bodyContentType,
  effectiveAuth,
  prepareAuthentication,
  prepareHeaders,
  selectedBody,
  textBody,
  variableValueString
} from './requestParts'

it('resolves inherited and disabled authentication', () => {
  const inherited = { type: 'bearer' as const, token: 'token' }
  const local = { type: 'basic' as const, username: 'user', password: 'pass' }
  expect(effectiveAuth('inherit', inherited)).toEqual(inherited)
  expect(effectiveAuth(local, inherited)).toEqual(local)
  expect(effectiveAuth(local, inherited, true)).toBeUndefined()
})

it('merges headers case-insensitively and renders values', () => {
  const headers = prepareHeaders(
    [
      { name: 'X-Test', value: 'old' },
      { name: 'x-test', value: 'new' },
      { name: 'X-Remove', value: 'old' },
      { name: 'x-remove', value: '', disabled: true }
    ],
    value => value.toUpperCase()
  )
  expect([...headers.values()]).toEqual([{ name: 'X-TEST', value: 'NEW' }])
})

it('prepares shared authentication while preserving unresolved template limitations', () => {
  expect(prepareAuthentication({ type: 'bearer', token: 'abc' })).toEqual({
    header: { name: 'Authorization', value: 'Bearer abc' }
  })
  expect(
    prepareAuthentication({ type: 'apikey', key: 'key', value: 'abc', placement: 'query' })
  ).toEqual({ query: { name: 'key', value: 'abc' } })
  expect(prepareAuthentication({ type: 'basic', username: '{{user}}', password: 'pass' })).toEqual({
    unsupported: 'basic'
  })
  expect(
    prepareAuthentication(
      { type: 'basic', username: '{{user}}', password: 'pass' },
      value => value.replace('{{user}}', 'alice'),
      true
    )
  ).toEqual({
    header: {
      name: 'Authorization',
      value: 'Basic ' + Buffer.from('alice:pass').toString('base64')
    }
  })
  expect(textBody('xml', '<a/>')).toBe('<a/>')
})

it('selects bodies and their content types', () => {
  expect(selectedBody({ type: 'json', data: '{}' })).toEqual({ type: 'json', data: '{}' })
  expect(bodyContentType('json')).toBe('application/json')
  expect(bodyContentType('form-urlencoded')).toBe('application/x-www-form-urlencoded')
  expect(bodyContentType('unknown')).toBeUndefined()
})

it('converts selected variable values to strings', () => {
  expect(variableValueString([{ value: 'old' }, { selected: true, value: 42 }])).toBe('42')
  expect(variableValueString({ data: 'text' })).toBe('text')
  expect(variableValueString(null)).toBe('')
})
