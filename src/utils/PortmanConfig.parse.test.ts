import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PortmanConfig } from 'types'
import { parsePortmanConfig } from './PortmanConfig.parse'

describe('parsePortmanConfig', () => {
  it('resolves internal references', async () => {
    const config = {
      definitions: { value: { type: 'string' } },
      field: { $ref: '#/definitions/value' }
    } as unknown as PortmanConfig

    const result = await parsePortmanConfig(config)
    expect(result._tag).toBe('Right')
    if (result._tag === 'Right') {
      expect((result.right as unknown as { field: unknown }).field).toEqual({ type: 'string' })
    }
  })

  it('returns an error for an unresolved reference', async () => {
    const config = { field: { $ref: '#/missing' } } as unknown as PortmanConfig

    const result = await parsePortmanConfig(config)
    expect(result._tag).toBe('Left')
    if (result._tag === 'Left') {
      expect(result.left.error).toBe('Failed to resolve configuration')
    }
  })

  it('resolves references to YAML files', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'portman-config-'))
    try {
      const file = join(directory, 'value.yaml')
      await writeFile(file, 'value: hello\n')
      const config = { field: { $ref: pathToFileURL(file).href } } as unknown as PortmanConfig
      const result = await parsePortmanConfig(config)
      expect(result._tag).toBe('Right')
      if (result._tag === 'Right') {
        expect((result.right as unknown as { field: unknown }).field).toEqual({ value: 'hello' })
      }
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})
