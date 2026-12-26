import { cyan, green, red, yellow } from './terminalColors'

it('uses basic ANSI colors in terminals and respects NO_COLOR', () => {
  const descriptor = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY')
  const noColor = process.env.NO_COLOR
  try {
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true })
    delete process.env.NO_COLOR
    expect([red('r'), green('g'), yellow('y'), cyan('c')]).toEqual([
      '\x1b[31mr\x1b[0m',
      '\x1b[32mg\x1b[0m',
      '\x1b[33my\x1b[0m',
      '\x1b[36mc\x1b[0m'
    ])
    process.env.NO_COLOR = '1'
    expect(green(42)).toBe('42')
    delete process.env.NO_COLOR
    Object.defineProperty(process.stdout, 'isTTY', { value: false, configurable: true })
    expect(red('plain')).toBe('plain')
  } finally {
    if (descriptor) Object.defineProperty(process.stdout, 'isTTY', descriptor)
    else Reflect.deleteProperty(process.stdout, 'isTTY')
    if (noColor === undefined) delete process.env.NO_COLOR
    else process.env.NO_COLOR = noColor
  }
})
