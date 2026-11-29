import { OpenAPI } from 'openapi-types'
import { OpenApiFormatter } from './OpenApiFormat'
import { changeCase } from 'openapi-format'

describe('OpenApiFormat', () => {
  let oas: OpenAPI.Document
  const oasFormatter = new OpenApiFormatter()

  describe('filter', () => {
    beforeEach(async () => {
      const oasYml = '__tests__/fixtures/crm.yml'
      const filterJson = '__tests__/fixtures/oas-format-filter.json'
      oas = await oasFormatter.filter({ inputFile: oasYml, filterFile: filterJson })
    })

    it('should filter an openapispec.yml and return an OpenAPI.Document', () => {
      expect(oas.info.title).toStrictEqual('CRM API')
      expect(oas).toMatchSnapshot()
    })

    it('should retain the original method map while filtering the document', () => {
      expect(oasFormatter.supportedMethodsByPath['/crm/companies']).toContain('GET')
      expect(oasFormatter.supportedMethodsByPath['/crm/companies']).toContain('POST')
    })

    it('should retain methods omitted by a method filter for fuzzing', async () => {
      const formatter = new OpenApiFormatter()
      const filtered = await formatter.filter({
        inputFile: '__tests__/fixtures/unsupported-methods.openapi.yml',
        filterFile: '__tests__/fixtures/unsupported-methods-filter.json'
      })
      expect(Object.keys(filtered.paths['/customers'] || {})).toContain('get')
      expect(Object.keys(filtered.paths['/customers'] || {})).not.toContain('post')
      expect(formatter.supportedMethodsByPath['/customers']).toEqual(['GET', 'POST'])
    })
  })

  describe('changeCase', () => {
    it('should change the case for a string', () => {
      const valueAsString = 'marcoPolo'
      const caseType = 'snakeCase'
      const result = changeCase(valueAsString, caseType)
      expect(result).toEqual('marco_polo')
    })
    it('should change the case for a string with a dot', () => {
      const valueAsString = 'marco.polo'
      const caseType = 'snakeCase'
      const result = changeCase(valueAsString, caseType)
      expect(result).toEqual('marco_polo')
    })
  })
})
