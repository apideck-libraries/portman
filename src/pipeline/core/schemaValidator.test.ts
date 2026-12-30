import standaloneCode from 'ajv/dist/standalone'
import { createSchemaValidator } from './schemaValidator'

it.each([false, true])('uses the same validation rules with standalone=%s', standalone => {
  const { ajv, normalized } = createSchemaValidator(
    {
      type: 'object',
      required: ['email', 'age', 'custom'],
      properties: {
        email: { type: 'string', format: 'email' },
        age: { type: 'number', minimum: 18, exclusiveMinimum: true },
        custom: { type: 'string', format: 'custom-format' }
      }
    },
    ['custom-format'],
    standalone
  )
  const validate = ajv.compile(normalized as object)
  expect(validate({ email: 'a@example.com', age: 19, custom: 'x' })).toBe(true)
  expect(validate({ email: 'invalid', age: 18, custom: 'x' })).toBe(false)
  expect(validate.errors).toHaveLength(2)
  if (standalone) expect(standaloneCode(ajv, validate)).toContain('validate')
})

it('selects the 2020 dialect for modern keywords', () => {
  const { ajv, normalized } = createSchemaValidator({
    type: 'array',
    prefixItems: [{ type: 'string' }],
    items: false
  })
  const validate = ajv.compile(normalized as object)
  expect(validate(['x'])).toBe(true)
  expect(validate(['x', 1])).toBe(false)
})
