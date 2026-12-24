import { readScript } from './scripts'
it('reads inline and file scripts', () => {
  expect(readScript('console.log(1)')).toBe('console.log(1)')
  expect(readScript('file:' + __filename)).toContain('reads inline and file scripts')
})

it('reports a missing explicit script file', () => {
  expect(() => readScript('file:./missing-portman-test-script.js')).toThrow('Script file not found')
})
