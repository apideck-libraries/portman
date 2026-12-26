import _ from 'lodash'
import type { OverwriteRequestConfig } from '../../../types'
import type { HttpDetails } from '../openCollectionTypes'
import type { PortmanCollection, PortmanOperation } from '../model'
import { parseJsonTemplate } from '../../utils/jsonTemplates'
import { updateEntries } from './overwriteValues'

export function overwriteRequestBody(
  result: PortmanCollection,
  op: PortmanOperation,
  http: HttpDetails,
  setting: OverwriteRequestConfig['overwriteRequestBody'],
  expandValue: (value: any) => any
): void {
  if (setting?.length) {
    const body = http.body
    if (
      body &&
      !Array.isArray(body) &&
      (body.type === 'form-urlencoded' || body.type === 'multipart-form')
    ) {
      updateEntries(expandValue, body.data, setting, undefined, true)
      if (body.type === 'multipart-form') for (const entry of body.data) entry.type ||= 'text'
    } else if (!body || Array.isArray(body) || body.type !== 'json') {
      ;(result.metadata.issues ||= []).push({
        severity: body ? 'error' : 'warning',
        capability: 'request-body-overwrite',
        requestId: op.requestId,
        message: 'Body overwrite skipped: request has no supported body'
      })
    } else {
      try {
        let data = parseJsonTemplate(body.data)
        for (const change of setting) {
          if (change.remove) {
            const parts = _.toPath(change.key)
            const last = parts.pop()
            const parent = parts.length ? _.get(data, parts) : data
            if (Array.isArray(parent) && last !== undefined && /^\d+$/.test(last))
              parent.splice(Number(last), 1)
            else _.unset(data, change.key)
            continue
          }
          if (change.value === undefined) continue
          // insert controls new properties, while existing properties can still be updated.
          if (change.insert === false && change.key !== '.' && !_.has(data, change.key)) continue
          let value = expandValue(change.value)
          const old = change.key === '.' ? data : _.get(data, change.key)
          if (change.overwrite === false && old !== undefined) {
            value =
              Array.isArray(old) && Array.isArray(value)
                ? old.concat(value)
                : _.isPlainObject(old) && _.isPlainObject(value)
                  ? { ...old, ...value }
                  : old + value
          }
          if (change.key === '.') {
            if (change.overwrite === true) data = value
            else if (_.isPlainObject(data) && _.isPlainObject(value)) data = { ...data, ...value }
          } else _.set(data, change.key, value)
        }
        body.data = JSON.stringify(data, null, 2)
      } catch {
        ;(result.metadata.issues ||= []).push({
          severity: 'error',
          capability: 'request-body-overwrite',
          requestId: op.requestId,
          message: 'Cannot overwrite an invalid JSON body'
        })
      }
    }
  }
}
