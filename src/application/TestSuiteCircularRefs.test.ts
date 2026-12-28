import { OpenAPIV3 } from 'openapi-types'
import { Collection } from 'postman-collection'
import { TestSuite, VariationWriter } from '../application'
import { OpenApiParser } from '../oas'
import { PostmanParser } from '../postman'
import { PortmanConfig } from '../types'

describe('TestSuite with ignoreCircularRefs', () => {
  it('should generate all contract tests for a response that stays a $ref', async () => {
    const oasParser = new OpenApiParser()
    await oasParser.convert({
      inputFile: '__tests__/fixtures/circular-response-ref.yml',
      ignoreCircularRefs: true
    })
    // Guard: the response must still be a $ref, otherwise this test covers nothing
    const operation = oasParser.oas.paths['/nodes']?.get as OpenAPIV3.OperationObject
    expect(operation.responses?.['200']).toEqual({ $ref: '#/components/responses/NodeResponse' })

    const postmanParser = new PostmanParser({
      collection: new Collection({
        item: [{ name: 'nodes', request: { method: 'GET', url: '{{baseUrl}}/nodes' } }]
      }),
      oasParser
    })
    const config = {
      version: 1.0,
      tests: {
        contractTests: [
          {
            openApiOperation: 'GET::/nodes',
            statusSuccess: { enabled: true },
            contentType: { enabled: true },
            jsonBody: { enabled: true },
            headersPresent: { enabled: true },
            schemaValidation: { enabled: true }
          }
        ]
      }
    } as PortmanConfig

    new TestSuite({ oasParser, postmanParser, config }).generateContractTests()

    const script = (postmanParser.mappedOperations[0].getTests().script.exec as string[]).join('\n')
    expect(script).toContain('[GET]::/nodes - Status code is 2xx')
    expect(script).toContain('[GET]::/nodes - Content-Type is application/json')
    expect(script).toContain('[GET]::/nodes - Response has JSON Body')
    expect(script).toContain('[GET]::/nodes - Response header X-Request-Id is present')
    expect(script).toContain('[GET]::/nodes - Schema is valid')
    expect(script).toContain('"$ref":"#/definitions/Node"')
  })

  describe('wildcard content type in openApiResponse', () => {
    const contractTests = [
      { contentType: { enabled: true } },
      { jsonBody: { enabled: true } },
      { schemaValidation: { enabled: true } }
    ]

    const setup = async (tests: PortmanConfig['tests']) => {
      const oasParser = new OpenApiParser()
      await oasParser.convert({
        inputFile: '__tests__/fixtures/circular-response-ref.yml',
        ignoreCircularRefs: true
      })
      const postmanParser = new PostmanParser({
        collection: new Collection({
          item: [{ name: 'nodes', request: { method: 'GET', url: '{{baseUrl}}/nodes' } }]
        }),
        oasParser
      })
      const config = { version: 1.0, tests } as PortmanConfig
      const testSuite = new TestSuite({ oasParser, postmanParser, config })
      testSuite.variationWriter = new VariationWriter({
        testSuite,
        variationFolderName: 'Variation Tests'
      })
      return { testSuite, operation: postmanParser.mappedOperations[0] }
    }

    it('should match the content type of a $ref response in contract tests', async () => {
      const { testSuite, operation } = await setup({
        contractTests: contractTests.map(test => ({
          openApiOperation: 'GET::/nodes',
          openApiResponse: '200::application/*',
          ...test
        }))
      } as PortmanConfig['tests'])
      testSuite.generateContractTests()

      const script = (operation.getTests().script.exec as string[]).join('\n')
      expect(script).toContain('[GET]::/nodes - Content-Type is application/json')
      expect(script).toContain('[GET]::/nodes - Response has JSON Body')
      expect(script).toContain('[GET]::/nodes - Schema is valid')
      expect(operation.item.request.headers.get('Accept')).toBe('application/json')
    })

    it('should match the content type of a $ref response in variation tests', async () => {
      const { testSuite } = await setup({
        variationTests: [
          {
            openApiOperation: 'GET::/nodes',
            openApiResponse: '200::application/*',
            variations: [{ name: 'Variation', tests: { contractTests } }]
          }
        ]
      } as PortmanConfig['tests'])
      testSuite.generateVariationTests()

      const { variationCollection } = testSuite.variationWriter as VariationWriter
      const json = JSON.stringify(variationCollection.toJSON())
      expect(json).toContain('[GET]::/nodes - Content-Type is application/json')
      expect(json).toContain('[GET]::/nodes - Response has JSON Body')
      expect(json).toContain('[GET]::/nodes - Schema is valid')
      expect(json).not.toContain('application/*')
    })
  })
})
