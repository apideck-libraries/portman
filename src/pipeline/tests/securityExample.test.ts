import os from 'os'
import path from 'path'
import fs from '../../utils/filesystem'
import { Portman } from '../../Portman'

function securitySummary(collection: any) {
  let requests = 0
  const checks: Record<string, number> = {}
  const visit = (items: any[]) => {
    for (const item of items) {
      if (item.item) visit(item.item)
      else if (item.request) {
        requests++
        const code = (item.event || []).flatMap((event: any) => event.script?.exec || []).join('\n')
        for (const match of code.matchAll(/\[security\] ([^'"]+)/g)) {
          checks[match[1]] = (checks[match[1]] || 0) + 1
        }
      }
    }
  }
  visit(collection.item)
  return { requests, checks }
}

it('preserves security checks and variations from the OWASP example', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'portman-security-'))
  const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  let portman: Portman | undefined
  try {
    portman = new Portman({
      oaLocal: path.resolve('examples/testsuite-security-tests/crm.openapi.yml'),
      portmanConfigPath: path.resolve(
        'examples/testsuite-security-tests/portman-config.security.json'
      ),
      output: path.join(root, 'collection.json')
    })
    await portman.runOpenCollection()
    const operations = Object.values(portman.getPortmanCollection()!.operations)
    expect(operations.some(op => op.scripts.some(script => script.code.includes('API8')))).toBe(
      true
    )
    expect(
      operations.some(op =>
        op.scripts.some(script => script.code.includes('Rejected without credentials'))
      )
    ).toBe(true)
    expect(operations.some(op => op.disableAuth)).toBe(true)
    expect(operations.some(op => op.assertions.some(check => check.type === 'json-schema'))).toBe(
      true
    )
    const exported = await fs.readJson(path.join(root, 'collection.json'))
    const legacy = await fs.readJson('examples/testsuite-security-tests/crm.postman.json')
    expect(securitySummary(exported)).toEqual(securitySummary(legacy))
  } finally {
    if (portman?.portmanTmpRoot) await fs.remove(portman.portmanTmpRoot)
    log.mockRestore()
    warn.mockRestore()
    await fs.remove(root)
  }
}, 60000)
