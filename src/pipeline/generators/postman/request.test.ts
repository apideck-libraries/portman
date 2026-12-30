import { toPostmanRequest, toPostmanResponse } from './request'

it('converts a request body, parameters and headers', () => {
  const request = toPostmanRequest({
    method: 'POST',
    url: 'https://api.example.com/users/:id',
    params: [
      { type: 'path', name: 'id', value: '42' },
      { type: 'query', name: 'limit', value: '2' }
    ],
    headers: [{ name: 'X-Test', value: 'yes' }],
    body: { type: 'json', data: '{"name":"Alice"}' }
  })
  expect(request.url.variable).toContainEqual(expect.objectContaining({ key: 'id', value: '42' }))
  expect(request.url.query).toContainEqual(expect.objectContaining({ key: 'limit', value: '2' }))
  expect(request.header).toContainEqual(expect.objectContaining({ key: 'X-Test', value: 'yes' }))
  expect(request.body).toMatchObject({ mode: 'raw', raw: '{"name":"Alice"}' })
})

it('converts saved responses with their original request', () => {
  const response = toPostmanResponse(
    { request: {}, response: { status: 200, body: { type: 'json', data: '{}' } } },
    { method: 'GET', url: 'https://api.example.com' },
    'OK'
  )
  expect(response).toMatchObject({
    name: 'OK',
    code: 200,
    body: '{}',
    originalRequest: { method: 'GET' }
  })
})
