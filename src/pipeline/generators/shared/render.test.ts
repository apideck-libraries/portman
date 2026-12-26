import { newReport, renderAssertion } from './render'
import { enrichmentFixture } from '../../../__tests__/testUtils/enrichmentFixtures'

it('renders recognizable assertion titles for each runtime', () => {
  const assertion = {
    type: 'status' as const,
    name: '[GET]::/users - Status code is 2xx',
    code: '2xx' as const
  }
  expect(renderAssertion(assertion, 'postman')).toContain(assertion.name)
  expect(renderAssertion(assertion, 'bruno')).toContain(assertion.name)
})

it('includes existing compatibility issues in the report', () => {
  const { collection } = enrichmentFixture()
  collection.metadata.issues = [{ severity: 'warning', capability: 'example', message: 'Example' }]
  expect(newReport(collection).issues).toEqual(collection.metadata.issues)
})
