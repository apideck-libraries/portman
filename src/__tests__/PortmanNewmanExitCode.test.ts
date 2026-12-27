import { Portman } from '../Portman'

it('warns and fails when Newman execution was requested but cannot run', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  try {
    await expect(new Portman({ runNewman: true }).runNewmanSuite()).rejects.toThrow(
      'Newman execution was skipped'
    )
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
