import { normalizeOperationScripts, normalizeScripts, readScript } from './scripts'
it('reads inline and file scripts', () => {
  expect(readScript('console.log(1)')).toBe('console.log(1)')
  expect(readScript('file:' + __filename)).toContain('reads inline and file scripts')
})

it('reports a missing explicit script file', () => {
  expect(() => readScript('file:./missing-portman-test-script.js')).toThrow('Script file not found')
})

it('normalizes generic scripts and legacy Postman aliases in order', () => {
  expect(normalizeScripts([{ type: 'after-response', runtime: 'bruno', code: 'after()' }])).toEqual(
    [{ phase: 'after-response', runtime: 'bruno', code: 'after()' }]
  )
  expect(
    normalizeOperationScripts(
      [
        {
          openApiOperationId: 'get',
          scripts: [{ type: 'before-request', runtime: 'portman', code: 'new()' }]
        }
      ],
      [{ openApiOperationId: 'get', scripts: ['old()'] }]
    )
  ).toEqual([
    {
      openApiOperationId: 'get',
      scripts: [{ phase: 'before-request', runtime: 'postman', code: 'old()' }]
    },
    {
      openApiOperationId: 'get',
      scripts: [{ phase: 'before-request', runtime: 'portman', code: 'new()' }]
    }
  ])
})
