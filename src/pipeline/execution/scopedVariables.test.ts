import { ScopedVariableStore } from './scopedVariables'

it('resolves scopes in order and keeps writes within a run and their scope', () => {
  const collection = [{ name: 'id', value: 'collection' }]
  const store = new ScopedVariableStore(collection, [{ name: 'id', value: 'environment' }], {
    cli: 'override',
    id: 'cli'
  })
  store.addFolder('0', [
    { name: 'id', value: 'outer' },
    { name: 'outer', value: 'yes' }
  ])
  store.addFolder('0/1', [{ name: 'id', value: 'inner' }])
  store.addFolder('1', [])
  const first = store.request(['0', '0/1'], [{ name: 'id', value: 'request' }])
  expect(first.values().id).toBe('cli')
  first.set('id', 42)
  first.set('token', 'new', 'environment')
  first.set('folderValue', false, 'folder')
  first.set('local', [1, 2], 'request')
  expect(first.values().id).toBe(42)
  expect(first.strings().id).toBe('42')
  const same = store.request(['0', '0/1'])
  expect(same.values()).toMatchObject({ id: 42, token: 'new', folderValue: false, outer: 'yes' })
  expect(same.values()).not.toHaveProperty('local')
  expect(store.request(['1']).values()).not.toHaveProperty('folderValue')
  expect(collection[0].value).toBe('collection')
  expect(() => store.request([]).set('x', 1, 'folder')).toThrow('No folder scope')
  same.unset('id')
  expect(first.values()).not.toHaveProperty('id')
  first.set('id', null)
  expect(same.values().id).toBeNull()
})

it('preserves typed OpenCollection values and ignores disabled and secret variables', () => {
  const store = new ScopedVariableStore([
    { name: 'n', value: { type: 'number', data: '3' } },
    { name: 'flag', value: { type: 'boolean', data: 'false' } },
    { name: 'obj', value: { type: 'object', data: '{"a":1}' } },
    { name: 'nil', value: { type: 'null', data: 'null' } },
    { name: 'variant', value: [{ selected: true, value: 'selected' }] },
    { name: 'disabled', disabled: true, value: 'no' },
    { name: 'secret', secret: true }
  ])
  expect(store.request([]).values()).toEqual({
    n: 3,
    flag: false,
    obj: { a: 1 },
    nil: null,
    variant: 'selected'
  })
})
