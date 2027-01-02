import { applyVariableAssignment } from './variableAssignments'
import { ScopedVariableStore } from './scopedVariables'
import type { NativeResponse } from './nativeAssertions'

const response: NativeResponse = {
  status: 200,
  elapsedMs: 1,
  headers: { location: '/items/1' },
  text: '{"items":[{"id":42}]}',
  body: { items: [{ id: 42 }] }
}

it('writes all assignment sources to runtime scope with their JSON types', () => {
  const store = new ScopedVariableStore()
  const scope = store.request([])
  expect(
    applyVariableAssignment(
      { name: 'id', source: 'response.body', path: 'items[0].id' },
      response,
      {},
      scope
    )
  ).toBe(true)
  applyVariableAssignment(
    { name: 'location', source: 'response.header', path: 'Location' },
    response,
    {},
    scope
  )
  applyVariableAssignment(
    { name: 'body', source: 'request.body', path: 'name' },
    response,
    { name: 'test' },
    scope
  )
  applyVariableAssignment({ name: 'flag', source: 'value', value: false }, response, {}, scope)
  expect(store.request([]).values()).toEqual({
    id: 42,
    location: '/items/1',
    body: 'test',
    flag: false
  })
  expect(
    applyVariableAssignment(
      { name: 'id', source: 'response.body', path: 'missing' },
      response,
      {},
      scope
    )
  ).toBe(false)
  expect(scope.values().id).toBe(42)
  expect(
    applyVariableAssignment({ name: 'nil', source: 'value', value: null }, response, {}, scope)
  ).toBe(true)
  expect(scope.values().nil).toBeNull()
})

it('continues assignments on non-JSON responses', () => {
  const scope = new ScopedVariableStore().request([])
  const html = { ...response, body: undefined, text: '<html>error</html>' }
  expect(
    applyVariableAssignment(
      { name: 'id', source: 'response.body', path: 'id' },
      html,
      { id: 1 },
      scope
    )
  ).toBe(false)
  expect(
    applyVariableAssignment(
      { name: 'id', source: 'request.body', path: 'id' },
      html,
      { id: 1 },
      scope
    )
  ).toBe(true)
  expect(scope.values().id).toBe(1)
})
