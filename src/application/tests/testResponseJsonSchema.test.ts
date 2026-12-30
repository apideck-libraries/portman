import { OpenAPIV3 } from 'openapi-types'
import { getOasMappedOperation } from '../../../__tests__/testUtils/getOasMappedOperation'
import { getPostmanMappedOperation } from '../../../__tests__/testUtils/getPostmanMappedOperation'
import Ajv from 'ajv'
import {
  convertJsonSchemaAdditionalProperties,
  convertUnsupportedJsonSchemaProperties,
  testResponseJsonSchema
} from '../../application'
import { OasMappedOperation } from '../../oas'
import { PostmanMappedOperation } from '../../postman'
import { ContractTestConfig, GlobalConfig } from '../../types'

describe('testResponseJsonSchema', () => {
  let oasOperation: OasMappedOperation
  let pmOperation: PostmanMappedOperation

  beforeEach(async () => {
    oasOperation = await getOasMappedOperation()
    pmOperation = await getPostmanMappedOperation()
  })

  it('should add test for valid json schema', async () => {
    const response = (oasOperation.schema?.responses?.['200'] as OpenAPIV3.ResponseObject)?.content
    const schema = response?.['application/json'].schema
    pmOperation = testResponseJsonSchema(
      { enabled: true } as ContractTestConfig,
      schema,
      pmOperation,
      oasOperation
    )
    const pmTest = pmOperation.getTests()
    expect(pmTest.script.exec).toMatchSnapshot()
  })

  it('should add test with separator symbol for valid json schema', async () => {
    const globalConfig = { separatorSymbol: '==' } as GlobalConfig
    const schema = (oasOperation.schema?.responses?.['200'] as OpenAPIV3.ResponseObject)?.content
    pmOperation = testResponseJsonSchema(
      { enabled: true } as ContractTestConfig,
      schema,
      pmOperation,
      oasOperation,
      [],
      globalConfig
    )
    const pmTest = pmOperation.getTests()
    expect(pmTest.script.exec).toMatchSnapshot()
  })

  it('should skip test for json schema with $ref', async () => {
    const schema = {
      type: 'object',
      properties: {
        foo: {
          $ref: '#/components/schemas/Foo'
        }
      }
    }

    pmOperation = testResponseJsonSchema(
      {} as ContractTestConfig,
      schema,
      pmOperation,
      oasOperation
    )
    const pmTest = pmOperation.getTests()
    expect(pmTest.script.exec).toMatchSnapshot()
  })

  it('should validate json schema with circular $ref when the OpenAPI document is given', async () => {
    const schema = {
      type: 'array',
      items: { $ref: '#/components/schemas/Node' }
    }
    const oasDoc = {
      components: {
        schemas: {
          Node: {
            type: 'object',
            properties: {
              label: { type: 'string', nullable: true },
              children: { type: 'array', items: { $ref: '#/components/schemas/Node' } }
            }
          }
        }
      }
    } as unknown as OpenAPIV3.Document

    pmOperation = testResponseJsonSchema(
      { enabled: true } as ContractTestConfig,
      schema,
      pmOperation,
      oasOperation,
      [],
      undefined,
      oasDoc
    )
    const exec = pmOperation.getTests().script.exec as string[]
    const script = exec.join('\n')
    expect(script).not.toContain('Disabled due to Circular Reference')
    expect(script).toContain('pm.response.to.have.jsonSchema(schema')
    expect(script).toContain('"$ref":"#/definitions/Node"')
    // nullable is converted inside the embedded definitions too
    expect(script).toContain('"label":{"type":["string","null"]}')
    expect(exec).toMatchSnapshot()
  })

  it('should skip test for invalid json schema', async () => {
    const schema = {
      type: 'array',
      maxItems: 100,
      items: {
        typess: ['object', 'null'],
        required: ['id', 'name'],
        properties: {
          id: { type: 'integer', format: 'int64' },
          name: { type: 'string' },
          tag: { type: 'string' }
        },
        type: [null, 'null']
      }
    }

    pmOperation = testResponseJsonSchema(
      {} as ContractTestConfig,
      schema,
      pmOperation,
      oasOperation
    )
    const pmTest = pmOperation.getTests()
    expect(pmTest.script.exec).toMatchSnapshot()
  })

  it('should add extra unknown formats', async () => {
    const schema = (oasOperation.schema?.responses?.['200'] as OpenAPIV3.ResponseObject)?.content
    pmOperation = testResponseJsonSchema(
      {} as ContractTestConfig,
      schema,
      pmOperation,
      oasOperation,
      ['abc', 'xyz']
    )
    const pmTest = pmOperation.getTests()
    expect(pmTest.script.exec).toMatchSnapshot()
  })

  it.skip('should remove minItems on items levels, for valid json schema', async () => {
    const schema = {
      type: 'array',
      items: {
        required: ['name'],
        properties: {
          id: {
            type: 'integer',
            example: 10
          },
          name: {
            type: 'string',
            example: 'doggie'
          },
          status: {
            type: 'string',
            description: 'pet status in the store',
            enum: ['available']
          }
        },
        type: 'object'
      },
      minItems: 2
    }
    pmOperation = testResponseJsonSchema(
      {} as ContractTestConfig,
      schema,
      pmOperation,
      oasOperation
    )
    const pmTest = pmOperation.getTests()
    expect(pmTest.script.exec).toMatchSnapshot()
  })

  it.skip('should remove minItems on items levels, for types array/null, for valid json schema', async () => {
    const schema = {
      type: ['array', 'null'],
      items: {
        required: ['name'],
        properties: {
          id: {
            type: 'integer',
            example: 10
          },
          name: {
            type: 'string',
            example: 'doggie'
          },
          status: {
            type: 'string',
            description: 'pet status in the store',
            enum: ['available']
          }
        },
        type: 'object'
      },
      minItems: 2
    }
    pmOperation = testResponseJsonSchema(
      {} as ContractTestConfig,
      schema,
      pmOperation,
      oasOperation
    )
    const pmTest = pmOperation.getTests()
    expect(pmTest.script.exec).toMatchSnapshot()
  })

  it.skip('should remove maxItems on items levels, for valid json schema', async () => {
    const schema = {
      type: 'array',
      items: {
        required: ['name'],
        properties: {
          id: {
            type: 'integer',
            example: 10
          },
          name: {
            type: 'string',
            example: 'doggie'
          },
          status: {
            type: 'string',
            description: 'pet status in the store',
            enum: ['available']
          }
        },
        type: 'object'
      },
      maxItems: 2
    }
    pmOperation = testResponseJsonSchema(
      {} as ContractTestConfig,
      schema,
      pmOperation,
      oasOperation
    )
    const pmTest = pmOperation.getTests()
    expect(pmTest.script.exec).toMatchSnapshot()
  })

  it.skip('should remove maxItems on items levels, for types array/null, for valid json schema', async () => {
    const schema = {
      type: ['array', 'null'],
      items: {
        required: ['name'],
        properties: {
          id: {
            type: 'integer',
            example: 10
          },
          name: {
            type: 'string',
            example: 'doggie'
          },
          status: {
            type: 'string',
            description: 'pet status in the store',
            enum: ['available']
          }
        },
        type: 'object'
      },
      maxItems: 2
    }
    pmOperation = testResponseJsonSchema(
      {} as ContractTestConfig,
      schema,
      pmOperation,
      oasOperation
    )
    const pmTest = pmOperation.getTests()
    expect(pmTest.script.exec).toMatchSnapshot()
  })

  it.skip('should remove minItems on nested levels, for type array, for valid json schema', async () => {
    const schema = {
      type: 'object',
      properties: {
        value: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: {
                type: 'string',
                example: 'p1'
              },
              name: {
                type: 'string',
                example: 'G-1'
              },
              ips: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    portMapping: {
                      type: 'integer',
                      example: 255
                    },
                    pool: {
                      type: 'string',
                      example: 'G-1'
                    }
                  },
                  additionalProperties: false
                },
                minItems: 2
              }
            },
            additionalProperties: false,
            required: ['id', 'name']
          }
        }
      }
    }
    pmOperation = testResponseJsonSchema(
      {} as ContractTestConfig,
      schema,
      pmOperation,
      oasOperation
    )
    const pmTest = pmOperation.getTests()
    expect(pmTest.script.exec).toMatchSnapshot()
  })

  it.skip('should remove minItems on nested levels, for types array/null, for valid json schema', async () => {
    const schema = {
      type: 'object',
      properties: {
        value: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: {
                type: 'string',
                example: 'p1'
              },
              name: {
                type: 'string',
                example: 'G-1'
              },
              ips: {
                type: ['array', 'null'],
                items: {
                  type: 'object',
                  properties: {
                    portMapping: {
                      type: 'integer',
                      example: 255
                    },
                    pool: {
                      type: 'string',
                      example: 'G-1'
                    }
                  },
                  additionalProperties: false
                },
                minItems: 2
              }
            },
            additionalProperties: false,
            required: ['id', 'name']
          }
        }
      }
    }
    pmOperation = testResponseJsonSchema(
      {} as ContractTestConfig,
      schema,
      pmOperation,
      oasOperation
    )
    const pmTest = pmOperation.getTests()
    expect(pmTest.script.exec).toMatchSnapshot()
  })

  it.skip('should remove maxItems on nested levels, for type array, for valid json schema', async () => {
    const schema = {
      type: 'object',
      properties: {
        value: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: {
                type: 'string',
                example: 'p1'
              },
              name: {
                type: 'string',
                example: 'G-1'
              },
              ips: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    portMapping: {
                      type: 'integer',
                      example: 255
                    },
                    pool: {
                      type: 'string',
                      example: 'G-1'
                    }
                  },
                  additionalProperties: false
                },
                maxItems: 2
              }
            },
            additionalProperties: false,
            required: ['id', 'name']
          }
        }
      }
    }
    pmOperation = testResponseJsonSchema(
      {} as ContractTestConfig,
      schema,
      pmOperation,
      oasOperation
    )
    const pmTest = pmOperation.getTests()
    expect(pmTest.script.exec).toMatchSnapshot()
  })

  it.skip('should remove maxItems on nested levels, for types array/null, for valid json schema', async () => {
    const schema = {
      type: 'object',
      properties: {
        value: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: {
                type: 'string',
                example: 'p1'
              },
              name: {
                type: 'string',
                example: 'G-1'
              },
              ips: {
                type: ['array', 'null'],
                items: {
                  type: 'object',
                  properties: {
                    portMapping: {
                      type: 'integer',
                      example: 255
                    },
                    pool: {
                      type: 'string',
                      example: 'G-1'
                    }
                  },
                  additionalProperties: false
                },
                maxItems: 2
              }
            },
            additionalProperties: false,
            required: ['id', 'name']
          }
        }
      }
    }
    pmOperation = testResponseJsonSchema(
      {} as ContractTestConfig,
      schema,
      pmOperation,
      oasOperation
    )
    const pmTest = pmOperation.getTests()
    expect(pmTest.script.exec).toMatchSnapshot()
  })

  it('should toggle additional properties to false on nested levels for valid json schema', async () => {
    const schema = {
      type: 'object',
      properties: {
        value: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: {
                type: 'string',
                example: 'p1'
              },
              name: {
                type: 'string',
                example: 'G-1'
              },
              ips: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    portMapping: {
                      type: 'integer',
                      example: 255
                    },
                    pool: {
                      type: 'string',
                      example: 'G-1'
                    }
                  },
                  additionalProperties: true
                },
                maxItems: 2
              }
            },
            additionalProperties: true,
            required: ['id', 'name']
          }
        }
      }
    }
    pmOperation = testResponseJsonSchema(
      { additionalProperties: false } as unknown as ContractTestConfig,
      schema,
      pmOperation,
      oasOperation
    )
    const pmTest = pmOperation.getTests()
    expect(pmTest.script.exec).toMatchSnapshot()
  })

  it('should toggle additional properties to true on nested levels for valid json schema', async () => {
    const schema = {
      type: 'object',
      properties: {
        value: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: {
                type: 'string',
                example: 'p1'
              },
              name: {
                type: 'string',
                example: 'G-1'
              },
              ips: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    portMapping: {
                      type: 'integer',
                      example: 255
                    },
                    pool: {
                      type: 'string',
                      example: 'G-1'
                    }
                  },
                  additionalProperties: false
                },
                maxItems: 2
              }
            },
            additionalProperties: false,
            required: ['id', 'name']
          }
        }
      }
    }
    pmOperation = testResponseJsonSchema(
      { additionalProperties: true } as unknown as ContractTestConfig,
      schema,
      pmOperation,
      oasOperation
    )
    const pmTest = pmOperation.getTests()
    expect(pmTest.script.exec).toMatchSnapshot()
  })

  it('should convert OpenAPI schema to valid json schema', async () => {
    const schema = {
      type: 'array',
      maxItems: 100,
      minItems: 2,
      items: {
        types: ['object', 'null'],
        nullable: true,
        required: ['id', 'name'],
        properties: {
          id: {
            type: 'integer',
            format: 'int64',
            nullable: true
          },
          name: {
            type: 'string'
          },
          tag: {
            type: 'string',
            example: 'sample-tag'
          },
          description: {
            type: 'string',
            deprecated: true
          },
          metadata: {
            type: 'object',
            properties: {
              createdBy: {
                type: 'string'
              },
              createdAt: {
                type: 'string',
                format: 'date-time'
              }
            },
            discriminator: 'type'
          }
        },
        maxItems: 2,
        minItems: 1
      }
    }

    const result = convertUnsupportedJsonSchemaProperties(schema)
    expect(result).toEqual({
      type: 'array',
      maxItems: 100, // Root level maxItems should be kept
      minItems: 2,
      items: {
        type: ['object', 'null'], // 'types' converted to 'type' and 'nullable' handled correctly
        required: ['id', 'name'],
        properties: {
          id: {
            type: ['integer', 'null'], // Nullable 'id' should have 'null' added to type
            format: 'int64'
          },
          name: {
            type: 'string'
          },
          tag: {
            type: 'string'
            // 'example' should be removed as it's OpenAPI-specific
          },
          description: {
            type: 'string'
            // 'deprecated' should be removed as it's OpenAPI-specific
          },
          metadata: {
            type: 'object',
            properties: {
              createdBy: {
                type: 'string'
              },
              createdAt: {
                type: 'string',
                format: 'date-time'
              }
            }
            // 'discriminator' should be removed as it's OpenAPI-specific
          }
        },
        maxItems: 2,
        minItems: 1
      }
    })
  })

  it('generates strict checks for composed recursive responses', () => {
    const doc = {
      components: {
        schemas: {
          Node: {
            type: 'object',
            properties: { id: { type: 'string' }, child: { $ref: '#/components/schemas/Node' } }
          }
        }
      }
    } as unknown as OpenAPIV3.Document
    const schema = {
      allOf: [
        { $ref: '#/components/schemas/Node' },
        { type: 'object', properties: { label: { type: 'string' } } }
      ]
    }
    const result = testResponseJsonSchema(
      { enabled: true, additionalProperties: false },
      schema,
      pmOperation,
      oasOperation,
      [],
      undefined,
      doc
    )
    const script = result.getTests()?.script?.exec?.join('\n') ?? ''
    const match = script.match(/^const schema = (.+)$/m)
    if (!match) throw new Error('Missing generated schema')
    const validate = new Ajv({ strict: false }).compile(JSON.parse(match[1]))
    expect(validate({ id: 'a', label: 'root', child: { id: 'b' } })).toBe(true)
    expect(validate({ id: 'a', extra: 1 })).toBe(false)
    expect(validate({ id: 'a', child: { id: 'b', extra: 1 } })).toBe(false)
  })

  it('includes the operation in strict schema warnings', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      testResponseJsonSchema(
        { enabled: true, additionalProperties: false },
        {
          allOf: [
            { properties: { data: { properties: { id: { type: 'string' } } } } },
            { properties: { data: { properties: { name: { type: 'string' } } } } }
          ]
        },
        pmOperation,
        oasOperation
      )
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(`[${pmOperation.method.toUpperCase()} ${pmOperation.path}]`)
      )
    } finally {
      warn.mockRestore()
    }
  })

  describe('convertJsonSchemaAdditionalProperties with additionalProperties false', () => {
    const validate = (schema: object, data: unknown): boolean =>
      new Ajv({ strict: false }).compile(
        convertJsonSchemaAdditionalProperties(schema as OpenAPIV3.SchemaObject, false)
      )(data) as boolean

    it('closes objects that declare properties', () => {
      const schema = { type: 'object', properties: { id: { type: 'string' } } }
      expect(validate(schema, { id: 'a' })).toBe(true)
      expect(validate(schema, { id: 'a', password_hash: 'x' })).toBe(false)
    })

    it('leaves free-form objects open', () => {
      const schema = {
        type: 'object',
        properties: { id: { type: 'string' }, metadata: { type: 'object' } }
      }
      expect(validate(schema, { id: 'a', metadata: { anything: 1 } })).toBe(true)
      expect(validate(schema, { id: 'a', extra: 1 })).toBe(false)
    })

    it('keeps the value schema of maps', () => {
      const schema = {
        type: 'object',
        properties: { labels: { type: 'object', additionalProperties: { type: 'string' } } }
      }
      expect(validate(schema, { labels: { env: 'prod' } })).toBe(true)
      expect(validate(schema, { labels: { env: 1 } })).toBe(false)
    })

    it('leaves allOf members open so composed objects still validate', () => {
      const schema = {
        allOf: [
          { type: 'object', properties: { id: { type: 'string' } } },
          { type: 'object', properties: { name: { type: 'string' } } }
        ]
      }
      expect(validate(schema, { id: 'a', name: 'b' })).toBe(true)
    })

    it('still closes nested objects inside allOf members', () => {
      const schema = {
        allOf: [
          {
            type: 'object',
            properties: { owner: { type: 'object', properties: { id: { type: 'string' } } } }
          }
        ]
      }
      expect(validate(schema, { owner: { id: 'a' } })).toBe(true)
      expect(validate(schema, { owner: { id: 'a', email: 'x' } })).toBe(false)
    })
  })
})
