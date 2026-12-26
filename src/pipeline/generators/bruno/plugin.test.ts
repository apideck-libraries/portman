import { BrunoOpenApiConverter } from '../../input/openapi'
import { fixtureDocument } from '../../../__tests__/testUtils/enrichmentFixtures'
import { BrunoPlugin } from './plugin'

it('generates Bruno collection files', () => {
  const collection = new BrunoOpenApiConverter().convert(fixtureDocument)
  const result = new BrunoPlugin().export(collection, { format: 'bruno' })
  const files = (result.data as { files: Record<string, string> }).files
  expect(files['bruno.json']).toBeDefined()
  expect(Object.keys(files).some(file => file.endsWith('.bru'))).toBe(true)
})
