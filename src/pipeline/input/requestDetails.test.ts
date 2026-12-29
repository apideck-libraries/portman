import { completeRequest } from './requestDetails'

it.each([
  [undefined, true],
  [true, false],
  [false, true]
])('respects enableOptionalParameters=%s for form fields', (enabled, disabled) => {
  const document = {
    paths: {
      '/form': {
        post: {
          requestBody: {
            content: {
              'application/x-www-form-urlencoded': {
                schema: {
                  type: 'object',
                  required: ['a'],
                  properties: { a: { type: 'string' }, b: { type: 'string' } }
                }
              }
            }
          }
        }
      }
    }
  }
  const item: any = {
    http: {
      method: 'POST',
      url: 'https://example.com/form',
      body: {
        type: 'form-urlencoded',
        data: [
          { name: 'a', value: '1' },
          { name: 'b', value: '2' }
        ]
      }
    }
  }
  completeRequest(item, document, '/form', 'POST', { enableOptionalParameters: enabled })
  expect(item.http.body.data[0].disabled).toBe(false)
  expect(item.http.body.data[1].disabled).toBe(disabled)
})
