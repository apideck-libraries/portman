import { preparePathParameters } from './pathParameters'

it('prepares embedded path parameters with caller-specific rendering and encoding', () => {
  const params = [
    { type: 'path', name: 'name', value: '{{name}}' },
    { type: 'path', name: 'ext', value: 'json' },
    { type: 'query', name: 'limit', value: '1' }
  ]
  const url = 'https://example.com/files/:name.:ext'
  const source = '/files/{name}.{ext}'
  expect(preparePathParameters(url, params, source, value => value, encodeURIComponent)).toBe(
    'https://example.com/files/%7B%7Bname%7D%7D.json'
  )
  expect(
    preparePathParameters(
      url,
      params,
      source,
      value => value.replace('{{name}}', 'a/b'),
      encodeURIComponent
    )
  ).toBe('https://example.com/files/a%2Fb.json')
})
