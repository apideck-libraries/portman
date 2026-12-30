import { writeOperationTestScript } from '../../application'
import { OasMappedOperation } from '../../oas'
import { PostmanMappedOperation } from '../../postman'
import { additionalProperties, ContractTestConfig, GlobalConfig } from 'types'
import traverse from 'neotraverse/legacy'
import { OpenAPIV3 } from 'openapi-types'
import Ajv from 'ajv'
import chalk from 'chalk'
import { embedRefDefinitions } from '../../utils'

export const testResponseJsonSchema = (
  schemaValidation: ContractTestConfig,
  // eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types, @typescript-eslint/no-explicit-any
  jsonSchema: any,
  pmOperation: PostmanMappedOperation,
  _oaOperation: OasMappedOperation,
  extraUnknownFormats: string[] = [],
  config?: GlobalConfig,
  oasDoc?: OpenAPIV3.Document
): PostmanMappedOperation => {
  // Schemas with circular references keep their $refs after dereferencing. Embed the referenced
  // schemas as definitions so the (recursive) schema can still be validated.
  const embedded = embedRefDefinitions(jsonSchema, oasDoc as unknown as Record<string, unknown>)
  jsonSchema = embedded.schema

  // overwrite JSON schema validation for additionalProperties
  if (schemaValidation.additionalProperties || schemaValidation.additionalProperties === false) {
    jsonSchema = convertJsonSchemaAdditionalProperties(
      jsonSchema,
      schemaValidation.additionalProperties
    )
  }

  // deletes nullable and adds "null" to type array if nullable is true
  jsonSchema = convertUnsupportedJsonSchemaProperties(jsonSchema)

  const split = config?.separatorSymbol ?? '::'
  const targetName = `${pmOperation.method.toUpperCase()}]${split}${pmOperation.path}`

  // Validate jsonSchema with AJV
  let validJsonSchema = true
  try {
    const ajv = new Ajv({ allErrors: true, strict: false, logger: false })
    ajv.compile(jsonSchema)
  } catch (e) {
    validJsonSchema = false
    // When invalid JSON schema, show a warning during conversion
    console.log(
      chalk.red(
        `schemaValidation skipped for[${pmOperation.method.toUpperCase()}]${split}${
          pmOperation.path
        }  ` + `${e.message}`
      )
    )
  }

  const jsonSchemaString = JSON.stringify(jsonSchema)
  const containsRef = !embedded.resolved
  let pmTest = ''

  const unknownFormats =
    '[' +
    ['int32', 'int64', 'float', 'double']
      .concat(extraUnknownFormats)
      .map(fmt => `"${fmt}"`)
      .join(', ') +
    ']'

  // Check - Response json schema check
  pmTest = [
    `// Response Validation\n`,
    `const schema = ${jsonSchemaString}\n\n`,
    `// Validate if response matches JSON schema \n`,
    `pm.test("[${targetName}`,
    ` - Schema is valid", function() {\n`,
    `    pm.response.to.have.jsonSchema(schema,{unknownFormats: ${unknownFormats}});\n`,
    `});\n`
  ].join('')

  if (!validJsonSchema) {
    pmTest = [
      `// Response Validation - Disabled due to Invalid JSON Schema\n`,
      `console.log('${targetName} response is not being validated against your spec!');\n`
    ].join('')
  }

  if (containsRef) {
    pmTest = [
      `// Response Validation - Disabled due to Circular Reference\n`,
      `console.log('${targetName} response is not being validated against your spec!');\n`
    ].join('')
  }

  writeOperationTestScript(pmOperation, pmTest)
  return pmOperation
}

/**
 * function to convert unsupported OpenAPI(3.0) properties to valid JSON schema properties
 * @param {*} oaSchema openAPI schema
 * @returns {*} Modified openAPI schema object that is compatible with JSON schema validation
 */
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types, @typescript-eslint/no-explicit-any
export const convertUnsupportedJsonSchemaProperties = (oaSchema: any): any => {
  const jsonSchema = JSON.parse(JSON.stringify(oaSchema)) // Deep copy of the schema object

  // OpenAPI-specific fields to remove, since not relevant for the response validation
  const openApiSpecificFields = [
    'discriminator',
    'readOnly',
    'writeOnly',
    'xml',
    'externalDocs',
    'example',
    'deprecated'
  ]

  // Recurse through OpenAPI Schema
  const traverse = obj => {
    for (const k in obj) {
      if (typeof obj[k] === 'object' && obj[k] !== null) {
        // Convert 'types' to 'type' if found
        if (obj[k]?.types) {
          obj[k].type = obj[k].types
          delete obj[k].types
        }

        // Handle nullable: add 'null' to type and remove nullable
        if (obj[k]?.nullable === true) {
          // Merge the existing type(s) with "null" correctly
          if (Array.isArray(obj[k].type)) {
            if (!obj[k].type.includes('null')) {
              obj[k].type.push('null')
            }
          } else if (obj[k].type) {
            // deletes nullable and adds "null" to type array if nullable is true
            const jsonTypes: string[] = []
            jsonTypes.push(obj[k].type)
            jsonTypes.push('null')
            obj[k].type = jsonTypes
          } else if (Array.isArray(obj[k].oneOf)) {
            obj[k].oneOf.push({ type: 'null' })
          } else if (Array.isArray(obj[k].anyOf)) {
            obj[k].anyOf.push({ type: 'null' })
          } else if (Array.isArray(obj[k].allOf)) {
            obj[k].anyOf = [{ allOf: obj[k].allOf }, { type: 'null' }]
            delete obj[k].allOf
          }
        }
        if (typeof obj[k]?.nullable === 'boolean') {
          delete obj[k].nullable
        }

        // OpenAPI 3.0 boolean exclusiveMinimum/exclusiveMaximum to the JSON schema number form
        for (const [exclusive, bound] of [
          ['exclusiveMinimum', 'minimum'],
          ['exclusiveMaximum', 'maximum']
        ]) {
          if (typeof obj[k]?.[exclusive] === 'boolean') {
            if (obj[k][exclusive] && obj[k][bound] !== undefined) {
              obj[k][exclusive] = obj[k][bound]
              delete obj[k][bound]
            } else {
              delete obj[k][exclusive]
            }
          }
        }

        // Remove OpenAPI-specific fields
        openApiSpecificFields.forEach(field => {
          if (field in obj[k]) {
            delete obj[k][field]
          }
        })

        // Recursively traverse the object
        traverse(obj[k])
      }
    }
  }
  // Wrap the schema so the root node is converted as well
  const wrapper = { schema: jsonSchema }
  traverse(wrapper)
  return wrapper.schema
}

/**
 * function to set additionalProperties on the object schemas of the OpenAPI(3.0) JSON schema
 *
 * `true` opens every object. `false` (strict mode) closes only the objects that declare their
 * properties, so the check fails on undeclared response fields without breaking schemas that
 * can't be closed:
 * - free-form objects (no `properties`) would reject every key
 * - maps (`additionalProperties` set to a schema in the spec) keep their value schema
 * - `allOf` members are left open, since each member only declares part of the properties
 * @param {*} oaSchema openAPI schema
 * @param additionalProperties
 */
export const convertJsonSchemaAdditionalProperties = (
  oaSchema: OpenAPIV3.SchemaObject,
  additionalProperties: additionalProperties | boolean
): OpenAPIV3.SchemaObject => {
  const jsonSchema = JSON.parse(JSON.stringify(oaSchema)) // Deep copy of the schema object

  // Recurse through schema
  traverse(jsonSchema).forEach(function (node) {
    const isObject =
      node?.type === 'object' || (Array.isArray(node?.type) && node.type.includes('object'))
    if (!isObject) return

    if (additionalProperties !== false) {
      node.additionalProperties = additionalProperties
      this.update(node)
      return
    }

    const declaresProperties =
      node.properties &&
      typeof node.properties === 'object' &&
      Object.keys(node.properties).length > 0
    const isAllOfMember = this.parent?.key === 'allOf'
    const isMap =
      node.additionalProperties !== null && typeof node.additionalProperties === 'object'
    if (!declaresProperties || isMap || isAllOfMember) return

    node.additionalProperties = false
    this.update(node)
  })

  return jsonSchema
}
