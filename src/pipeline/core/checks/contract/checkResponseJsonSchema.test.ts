import { checkResponseJsonSchema } from './checkResponseJsonSchema'
import { enrichmentFixture } from '../../../../__tests__/testUtils/enrichmentFixtures'

it('creates the enabled checkResponseJsonSchema assertion', () => {
  const { op } = enrichmentFixture()
  checkResponseJsonSchema(op, { schemaValidation: { enabled: true } }, { type: 'object' })
  expect(op.assertions).toEqual([
    { type: 'json-schema', name: 'Schema is valid', schema: { type: 'object' } }
  ])
  expect(op.hasContractTests).toBe(true)
})
