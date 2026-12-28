import { OpenAPIV3 } from 'openapi-types'
import { Collection } from 'postman-collection'
import { TestSuite } from '../application'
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
})
