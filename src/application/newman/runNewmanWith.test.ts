import { runNewmanWith, warnNewmanExternal } from './runNewmanWith'

it('explains how to run Newman externally', () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  try {
    warnNewmanExternal()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Execution was skipped'))
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('npx newman run'))
  } finally {
    warn.mockRestore()
  }
})

it('rejects programmatic Newman execution instead of reporting a successful run', async () => {
  await expect(runNewmanWith('collection.json', 'environment.json', undefined, {})).rejects.toThrow(
    'Run the exported Postman collection with Newman'
  )
})
