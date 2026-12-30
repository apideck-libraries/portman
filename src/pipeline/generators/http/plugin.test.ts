import { BrunoOpenApiConverter } from '../../input/openapi'
import { fixtureDocument } from '../../../__tests__/testUtils/enrichmentFixtures'
import { HttpPlugin } from './plugin'

it('generates a portable HTTP request', () => {
  const collection = new BrunoOpenApiConverter().convert(fixtureDocument)
  const result = new HttpPlugin().export(collection, { format: 'http' })
  expect(result.data).toEqual(expect.stringContaining('POST '))
  expect(result.report.issues.filter(issue => issue.severity === 'error')).toEqual([])
})
