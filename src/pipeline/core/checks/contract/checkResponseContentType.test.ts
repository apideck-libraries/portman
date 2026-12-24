import { checkResponseContentType } from './checkResponseContentType'
import { enrichmentFixture } from '../../../../__tests__/testUtils/enrichmentFixtures'

it('creates the enabled checkResponseContentType assertion', () => {
  const { op } = enrichmentFixture()
  checkResponseContentType(op, { contentType: { enabled: true } }, 'application/json')
  expect(op.assertions).toEqual([
    {
      type: 'header',
      name: 'Content-Type is application/json',
      header: 'Content-Type',
      check: { contains: 'application/json' }
    }
  ])
  expect(op.hasContractTests).toBe(true)
})
