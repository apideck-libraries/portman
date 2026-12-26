import { BrunoOpenApiConverter } from '../../input/openapi'
import { fixtureDocument } from '../../../__tests__/testUtils/enrichmentFixtures'
import { OpenCollectionPlugin } from './plugin'

it('exports a validated OpenCollection without mutating its input', () => {
  const collection = new BrunoOpenApiConverter().convert(fixtureDocument)
  const original = JSON.stringify(collection)
  const result = new OpenCollectionPlugin().export(collection, {
    format: 'opencollection',
    layout: 'directory'
  })
  expect(result.data).toMatchObject({ bundled: false, info: { name: 'Fixture' } })
  expect(JSON.stringify(collection)).toBe(original)
})
