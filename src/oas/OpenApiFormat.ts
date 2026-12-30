import { OpenAPIV3 } from 'openapi-types'
import openapiFormat, { OpenAPIFilterOptions, OpenAPIFilterSet } from 'openapi-format'
import { METHODS } from '../utils/methods'

export interface IOpenApiFormatterConfig {
  inputFile: string
  filterFile: string
  outputFile?: string
}

export class OpenApiFormatter {
  public oas: OpenAPIV3.Document
  public supportedMethodsByPath: Record<string, string[]> = {}

  async filter(options: IOpenApiFormatterConfig): Promise<OpenAPIV3.Document> {
    const inputFilePath = options.inputFile
    const filterFilePath = options.filterFile
    const filterOptions = {} as OpenAPIFilterOptions

    // Load OpenAPI file
    this.oas = (await openapiFormat.parseFile(inputFilePath, {
      bundle: true
    })) as unknown as OpenAPIV3.Document
    this.supportedMethodsByPath = Object.entries(this.oas.paths || {}).reduce(
      (methodsByPath, [path, pathItem]) => {
        methodsByPath[path] = Object.keys(pathItem || {})
          .filter(method => METHODS.includes(method.toUpperCase()))
          .map(method => method.toUpperCase())
        return methodsByPath
      },
      {} as Record<string, string[]>
    )

    // Load filter file
    const filterSet = (await openapiFormat.parseFile(filterFilePath)) as OpenAPIFilterSet
    filterOptions.filterSet = filterSet

    // Filter OpenAPI file
    const resFilter = await openapiFormat.openapiFilter(this.oas, filterOptions)
    this.oas = resFilter.data as OpenAPIV3.Document

    // Write filtered OpenAPI file as YAML
    if (options.outputFile) {
      await openapiFormat.writeFile(options.outputFile, this.oas, { format: 'yaml' })
    }

    return this.oas
  }

  async parseFile(filePath: string): Promise<Record<string, unknown>> {
    return await openapiFormat.parseFile(filePath)
  }

  async writeFile(filePath: string, data = {}, options = {}): Promise<void> {
    return await openapiFormat.writeFile(filePath, data, options)
  }

  changeCase(valueAsString: string, caseType: string): string {
    if (caseType === 'lowerCase') return valueAsString.toLowerCase()
    if (caseType === 'upperCase') return valueAsString.toUpperCase()
    return openapiFormat.changeCase(valueAsString, caseType)
  }
}
