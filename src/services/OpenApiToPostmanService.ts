import fs from '../utils/filesystem'
import oaConverter from 'openapi-to-postmanv2'
import { OpenAPIV3 } from 'openapi-types'
import { startProgress } from '../utils/progress'
import path from 'path'

export interface IOpenApiToPostmanConfig {
  inputFile?: string
  openApiObj?: OpenAPIV3.Document
  outputFile: string
  configFile: string
}

export class OpenApiToPostmanService {
  openApiObj: OpenAPIV3.Document

  async convert(options: IOpenApiToPostmanConfig): Promise<Record<string, unknown>> {
    return await new Promise((resolve, reject) => {
      let converterOptions = {
        parametersResolution: undefined as string | undefined,
        requestParametersResolution: undefined as string | undefined,
        exampleParametersResolution: undefined as string | undefined
      }
      const { inputFile, openApiObj, configFile, outputFile } = options

      if (openApiObj) {
        this.openApiObj = openApiObj
      } else if (inputFile) {
        this.openApiObj = JSON.parse(fs.readFileSync(path.resolve(inputFile), 'utf8'))
      } else {
        throw new Error('Missing OpenApiSpec Input.')
      }

      // apply options from config file if present
      if (configFile) {
        converterOptions = JSON.parse(fs.readFileSync(path.resolve(configFile), 'utf8'))

        // Fallback parametersResolution
        if (!converterOptions?.parametersResolution) {
          if (converterOptions?.requestParametersResolution) {
            converterOptions.parametersResolution = converterOptions.requestParametersResolution
          }
          if (converterOptions?.exampleParametersResolution) {
            converterOptions.parametersResolution = converterOptions.exampleParametersResolution
          }
        }
      }

      const progress = startProgress('Converting OpenApi to Postman Collection')

      // Convert OpenApi to Postman collection
      oaConverter.convertV2(
        {
          type: 'json',
          data: this.openApiObj
        },
        converterOptions,
        (err, status) => {
          if (err) {
            progress.fail(err.toString())
            reject(err)
            return
          }
          if (!status.result) {
            progress.fail(status.reason)
            reject(status.reason)
            return
          } else if (outputFile) {
            const filePath = path.resolve(outputFile)

            try {
              fs.outputFileSync(filePath, JSON.stringify(status.output[0].data, null, 4))
            } catch (error) {
              console.log('Could not write to file', error)
              progress.fail(error.toString())
              reject(error)
              return
            }

            // Return Postman collection
            progress.succeed('Conversion successful')
            resolve(status.output[0].data)
          } else {
            progress.succeed('Conversion successful')
            resolve(status.output[0].data)
          }
        }
      )
    })
  }
}
