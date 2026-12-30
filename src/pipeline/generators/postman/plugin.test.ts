import { BrunoOpenApiConverter } from '../../input/openapi'
import { fixtureDocument } from '../../../__tests__/testUtils/enrichmentFixtures'
import { PostmanPlugin } from './plugin'

it('generates a Postman collection from the Portman model', () => {
  const collection = new BrunoOpenApiConverter().convert(fixtureDocument)
  const result = new PostmanPlugin().export(collection, { format: 'postman' })
  expect(result.data).toMatchObject({
    info: { name: 'Fixture', schema: expect.stringContaining('collection/v2.1.0') },
    item: expect.any(Array)
  })
  expect(result.report.issues.filter(issue => issue.severity === 'error')).toEqual([])
})
