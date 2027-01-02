import { addPreRequestScripts, readScript } from './scripts'
import type { PortmanOperation } from './model'
it('reads inline and file scripts', () => {
  expect(readScript('console.log(1)')).toBe('console.log(1)')
  expect(readScript('file:' + __filename)).toContain('reads inline and file scripts')
})

it('reports a missing explicit script file', () => {
  expect(() => readScript('file:./missing-portman-test-script.js')).toThrow('Script file not found')
})

it('adds pre-request scripts in order', () => {
  const op: PortmanOperation = {
    requestId: 'request',
    itemPath: [],
    assertions: [],
    variableAssignments: [],
    scripts: []
  }
  addPreRequestScripts(op, ['first()', 'second()'])
  expect(op.scripts).toEqual([
    { runtime: 'postman', phase: 'before-request', code: 'first()' },
    { runtime: 'postman', phase: 'before-request', code: 'second()' }
  ])
  addPreRequestScripts(op, ['bru.setVar("ready", "yes")'], 'bruno')
  expect(op.scripts[2]).toEqual({
    runtime: 'bruno',
    phase: 'before-request',
    code: 'bru.setVar("ready", "yes")'
  })
})
