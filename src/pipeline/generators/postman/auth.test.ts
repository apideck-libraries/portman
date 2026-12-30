import { authToPostman, postmanDescription, runtimeAuthToPostman } from './auth'

it('converts bearer authentication and descriptions', () => {
  expect(authToPostman({ type: 'bearer', token: '{{bearerToken}}' })).toEqual({
    type: 'bearer',
    bearer: [{ key: 'token', value: '{{bearerToken}}', type: 'string' }]
  })
  expect(postmanDescription('Details')).toEqual({ content: 'Details', type: 'text/plain' })
  expect(authToPostman('inherit')).toBeUndefined()
})

it('preserves runtime authentication parameters', () => {
  expect(
    runtimeAuthToPostman({ runtime: 'postman', type: 'digest', parameters: { username: 'alice' } })
  ).toEqual({ type: 'digest', digest: [{ key: 'username', value: 'alice', type: 'string' }] })
})
