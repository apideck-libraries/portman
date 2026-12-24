import fs from '../utils/filesystem'
import { Collection } from 'postman-collection'
import { OpenApiParser } from '../oas'
import { PostmanMappedOperation, PostmanParser } from '../postman'

describe('PostmanMappedOperation', () => {
  let postmanParser: PostmanParser
  let oasParser: OpenApiParser
  let mappedOperation: PostmanMappedOperation

  const postmanJson = '__tests__/fixtures/crm.postman.json'
  const oasYml = '__tests__/fixtures/crm.yml'

  beforeEach(async () => {
    oasParser = new OpenApiParser()
    await oasParser.convert({ inputFile: oasYml })
    const postmanObj = JSON.parse(fs.readFileSync(postmanJson).toString())
    postmanParser = new PostmanParser({
      collection: new Collection(postmanObj),
      oasParser: oasParser
    })
    mappedOperation = postmanParser.mappedOperations[2]
  })

  it('should use the operationIdMap to add id', () => {
    expect(mappedOperation.id).toStrictEqual('companiesOne')
  })

  it('should use the normalise the paths', () => {
    expect(mappedOperation.path).toStrictEqual('/crm/companies/:id')
    expect(mappedOperation.pathRef).toStrictEqual('GET::/crm/companies/{id}')
  })

  describe('clone()', () => {
    it('should create a clean copy of itself', () => {
      const clone = mappedOperation.clone({
        newId: 'getCompanyVariation',
        name: 'Get Company - Variation'
      })
      expect(clone.id).toEqual('getCompanyVariation')
      expect(clone.item.request).toMatchSnapshot()
    })
  })

  describe('normalizedPathRef()', () => {
    it('should return a normalized PathRef', () => {
      mappedOperation.item.request.url.path = ['crm', 'companies', ':id']
      const pathRef = mappedOperation.normalizedPathRef('GET')
      expect(pathRef).toEqual('GET::/crm/companies/{id}')
    })

    it('should return a normalized PathRef with postman variables', () => {
      mappedOperation.item.request.url.path = ['crm', 'companies({{id}})']
      const pathRef = mappedOperation.normalizedPathRef('GET')
      expect(pathRef).toEqual('GET::/crm/companies({id})')
    })

    it('should return a normalized PathRef, with colon in url', () => {
      mappedOperation.item.request.url.path = ['api', 'v1', 'configs:batch-delete']
      const pathRef = mappedOperation.normalizedPathRef('GET')
      expect(pathRef).toEqual('GET::/api/v1/configs:batch-delete')
    })
  })
})
