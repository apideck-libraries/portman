import Ajv, { ValidateFunction } from 'ajv'
import schema from '@opencollection/schema/src/opencollection.schema.json'
import type { OpenCollection } from '@opencollection/types'

let validate: ValidateFunction | undefined

export function validateOpenCollection(collection: OpenCollection): void {
  if (!validate) validate = new Ajv({ strict: false, allErrors: true }).compile(schema)
  if (!validate(collection)) {
    throw new Error('Invalid OpenCollection: ' + JSON.stringify(validate.errors))
  }
}
