import { addVariables } from './assignVariables'
import { enrichmentFixture, fixtureDocument } from '../../../__tests__/testUtils/enrichmentFixtures'
it('records assignments from each supported source', () => {
  const { op } = enrichmentFixture()
  addVariables(
    op,
    [
      { name: 'id', responseBodyProp: 'id' },
      { name: 'location', responseHeaderProp: 'Location' },
      { name: 'name', requestBodyProp: 'name' },
      { name: 'count', value: 3 }
    ],
    undefined,
    fixtureDocument
  )
  expect(op.variableAssignments).toEqual([
    { name: 'id', source: 'response.body', path: 'id', value: undefined },
    { name: 'location', source: 'response.header', path: 'Location', value: undefined },
    { name: 'name', source: 'request.body', path: 'name', value: undefined },
    { name: 'count', source: 'value', path: undefined, value: 3 }
  ])
})
