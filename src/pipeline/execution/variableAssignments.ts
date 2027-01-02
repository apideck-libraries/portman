import { get } from 'lodash'
import type { VariableAssignment } from '../core/model'
import type { NativeResponse } from './nativeAssertions'
import type { RequestVariables } from './scopedVariables'

/** Portman's structured assignments retain their source and path semantics. */
export function applyVariableAssignment(
  assignment: VariableAssignment,
  response: NativeResponse,
  requestBody: unknown,
  variables: RequestVariables
): boolean {
  let value: unknown
  if (assignment.source === 'value') value = assignment.value
  else if (assignment.source === 'response.header')
    value = response.headers[(assignment.path || '').toLowerCase()]
  else {
    const source =
      assignment.source === 'response.body'
        ? response.body === undefined
          ? {}
          : response.body
        : requestBody
    value = assignment.path && assignment.path !== '.' ? get(source, assignment.path) : source
  }
  return variables.assign(assignment.name, value)
}
