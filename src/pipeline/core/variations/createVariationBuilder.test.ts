import { createVariationBuilder } from './createVariationBuilder'
import { enrichmentFixture, fixtureDocument } from '../../../__tests__/testUtils/enrichmentFixtures'
import { clone } from '../../core/model'
it('creates an independent request with a stable source reference', () => {
  const { collection, op, http } = enrichmentFixture()
  const folder: any = { info: { name: 'Variations', type: 'folder' }, items: [] }
  collection.collection.items!.push(folder)
  const build = createVariationBuilder(collection, {}, fixtureDocument)
  build(
    op,
    {
      name: 'Changed',
      tests: {},
      overwrites: { overwriteRequestHeaders: [{ key: 'X-Test', value: 'new' }] }
    },
    folder,
    [1],
    {}
  )
  const variation = Object.values(collection.operations).find(candidate => candidate !== op)!
  expect(variation.source).toEqual(op.source)
  expect(variation.itemPath).toEqual([1, 0])
  expect(folder.items[0].http.headers[0].value).toBe('new')
  expect(http.headers?.[0].value).toBe('old')
})

it('expands wildcard media types from referenced responses', () => {
  const { collection, op } = enrichmentFixture()
  const document = clone(fixtureDocument) as any
  document.components = {
    responses: {
      User: {
        description: 'OK',
        content: { 'application/json': {}, 'application/xml': {} }
      }
    }
  }
  document.paths['/users/{id}'].post.responses['200'] = { $ref: '#/components/responses/User' }
  const folder: any = { info: { name: 'Variations', type: 'folder' }, items: [] }
  collection.collection.items!.push(folder)
  createVariationBuilder(collection, {}, document)(
    op,
    {
      name: 'Media',
      openApiResponse: '200::application/*',
      tests: { contractTests: [{ contentType: { enabled: true } }] }
    },
    folder,
    [1],
    {}
  )
  expect(folder.items).toHaveLength(2)
  expect(
    folder.items.map((item: any) => item.http.headers.find((h: any) => h.name === 'Accept').value)
  ).toEqual(['application/json', 'application/xml'])
})
