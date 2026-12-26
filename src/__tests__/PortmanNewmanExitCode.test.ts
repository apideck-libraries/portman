import { Portman } from '../Portman'

it('warns and skips Newman execution when requested', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  try {
    await new Portman({ runNewman: true }).runNewmanSuite()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Execution was skipped'))
  } finally {
    warn.mockRestore()
  }
})

it('does not warn when Newman was not requested', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  try {
    await new Portman().runNewmanSuite()
    expect(warn).not.toHaveBeenCalled()
  } finally {
    warn.mockRestore()
  }
})
