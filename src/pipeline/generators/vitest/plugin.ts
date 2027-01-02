import { toPath } from 'lodash'
import type {
  ExportOptions,
  ExportResult,
  OutputArtifact,
  OutputPlugin,
  PortmanCollection,
  PortmanOperation
} from '../../core/model'
import { clone } from '../../core/model'
import { orderedReplacements, replaceValues } from '../../core/replacements'
import { preparePathParameters } from '../../utils/pathParameters'
import {
  bodyContentType,
  effectiveAuth,
  selectedBody,
  textBody,
  variableValueString
} from '../../utils/requestParts'
import { finish, newReport, unsupported } from '../shared/render'
import { createSchemaValidator } from '../../core/schemaValidator'
import fs from '../../../utils/filesystem'
import path from 'path'
import { writeDirectoryArtifact } from '../../utils/writeDirectoryArtifact'
import { generateVitestFiles, supportedDynamicVariables, VitestRequest } from './codegen'

const artifact: OutputArtifact = {
  extension: () => '',
  write: async (data, destination) => {
    const files = (data as { files: Record<string, string> }).files
    writeDirectoryArtifact(destination, 'Vitest', directory => {
      for (const [file, content] of Object.entries(files))
        fs.outputFileSync(path.join(directory, file), content)
    })
  }
}

function variables(entries: any[] = []): Record<string, string> {
  const result: Record<string, string> = Object.create(null)
  for (const entry of entries) {
    if (entry.name && !entry.disabled && !entry.secret)
      result[entry.name] = variableValueString(entry.value)
  }
  return result
}

function parts(path?: string): string[] {
  return path && path !== '.' ? toPath(path) : []
}

/** Export readable Vitest tests and their supporting utilities. */
export class VitestPlugin implements OutputPlugin {
  readonly artifact = artifact

  export(input: PortmanCollection, options: ExportOptions): ExportResult {
    const report = newReport(input)
    const rules = orderedReplacements(input)
    const collection = clone(input)
    collection.collection = replaceValues(collection.collection, rules)
    collection.operations = replaceValues(collection.operations, rules)
    const root = collection.collection
    const issue = (capability: string, message: string, requestId?: string) => {
      report.issues.push({
        severity: options.compatibility === 'warn' ? 'warning' : 'error',
        capability,
        message,
        requestId
      })
    }
    const scriptIssue = (message: string, requestId?: string) =>
      issue('custom-script', message, requestId)
    const dynamicVariables = new Set(
      Array.from(
        JSON.stringify([collection.collection, collection.operations]).matchAll(
          /\{\{(\$[^{}]+)\}\}/g
        ),
        match => match[1]
      )
    )
    for (const variable of dynamicVariables)
      if (!supportedDynamicVariables.has(variable))
        issue('dynamic-variable', 'Unsupported Postman dynamic variable: ' + variable)
    if (input.metadata.globalScripts?.length || root.request?.scripts?.length)
      scriptIssue('Collection scripts cannot run in Vitest')
    if (root.request?.actions?.length)
      issue('variable-assignment', 'Collection actions cannot run in Vitest')
    if (input.metadata.runtimeAuth)
      issue('authentication', 'Postman-specific authentication cannot run in Vitest')

    const environments = (root.config?.environments || []).map(env => ({
      name: env.name,
      variables: variables(env.variables)
    }))
    const byPath = new Map(
      Object.values(collection.operations).map(op => [op.itemPath.join('/'), op])
    )
    const requests: VitestRequest[] = []
    const visit = (
      items: any[] = [],
      parent: number[] = [],
      defaults: any = {},
      folderPath: string[] = []
    ) => {
      items.forEach((item, index) => {
        const location = [...parent, index]
        if (item.items) {
          const folder = item.request || {}
          if (folder.scripts?.length) scriptIssue('Folder scripts cannot run in Vitest')
          if (folder.actions?.length)
            issue('variable-assignment', 'Folder actions cannot run in Vitest')
          visit(
            item.items,
            location,
            {
              auth: effectiveAuth(folder.auth, defaults.auth),
              headers: [...(defaults.headers || []), ...(folder.headers || [])],
              variables: [...(defaults.variables || []), ...(folder.variables || [])],
              settings: folder.settings || defaults.settings
            },
            [...folderPath, item.info?.name || 'Folder']
          )
          return
        }
        const op: PortmanOperation | undefined = byPath.get(location.join('/'))
        if (!op) throw new Error('Missing request identity: ' + location.join('/'))
        const id = op.requestId
        if (!item.http) {
          issue('request-type', 'Only HTTP requests can run in Vitest', id)
          return
        }
        if (op.scripts.length || item.runtime?.scripts?.length)
          scriptIssue('Request scripts cannot run in Vitest', id)
        if (item.runtime?.actions?.length)
          issue('variable-assignment', 'OpenCollection actions cannot run in Vitest', id)
        if (op.runtimeAuth)
          issue('authentication', 'Postman-specific authentication cannot run in Vitest', id)
        const auth = effectiveAuth(item.http.auth, defaults.auth, op.disableAuth)
        if (auth && auth !== 'inherit' && !['basic', 'bearer', 'apikey'].includes(auth.type))
          issue('authentication', 'Unsupported authentication: ' + auth.type, id)
        const http = item.http
        if (['CONNECT', 'TRACE', 'TRACK'].includes(String(http.method).toUpperCase())) {
          issue('http-method', 'Fetch cannot send HTTP method ' + http.method, id)
          return
        }
        const pathValues: [string, string][] = []
        const url = preparePathParameters(
          http.url || '',
          http.params || [],
          op.source?.path,
          (v: string) => v,
          (v: string) => {
            const marker = '__PORTMAN_PATH_' + requests.length + '_' + pathValues.length + '__'
            pathValues.push([marker, v])
            return marker
          }
        )
        const body = selectedBody(http.body)
        if (body && ['GET', 'HEAD'].includes(String(http.method).toUpperCase())) {
          issue('request-body', 'Fetch cannot send a body with ' + http.method, id)
          return
        }
        let bodySpec: any
        if (body && ['json', 'text', 'xml', 'sparql', 'form-urlencoded'].includes(body.type)) {
          bodySpec = {
            type: body.type,
            data: body.type === 'form-urlencoded' ? body.data : textBody(body.type, body.data),
            contentType: bodyContentType(body.type)
          }
        } else if (body) issue('request-body', 'Unsupported request body: ' + body.type, id)
        const settings = { ...defaults.settings?.http, ...item.settings }
        const allowed = [
          'encodeUrl',
          'timeout',
          'followRedirects',
          'maxRedirects',
          'forwardAuthorizationHeader',
          'httpVersion'
        ]
        if (
          Object.keys(settings).some(key => !allowed.includes(key)) ||
          settings.encodeUrl === false ||
          (settings.httpVersion && !['auto', 'inherit'].includes(settings.httpVersion)) ||
          settings.forwardAuthorizationHeader === true
        )
          issue('request-settings', 'Unsupported request settings in Vitest', id)
        if (settings.followRedirects === true && typeof settings.maxRedirects === 'number')
          issue('request-settings', 'Fetch cannot enforce a custom redirect limit', id)

        const assertions: any[] = []
        for (const assertion of op.assertions) {
          if (
            (assertion.type === 'body' || assertion.type === 'header') &&
            assertion.check.custom
          ) {
            unsupported(
              report,
              options,
              op,
              assertion.name,
              'Custom assertion chains cannot run in Vitest'
            )
            continue
          }
          let schemaDetails: Record<string, unknown> = {}
          if (assertion.type === 'json-schema') {
            try {
              const { ajv, normalized, ignoredFormats, fallbackPatterns, unsupportedPatterns } =
                createSchemaValidator(assertion.schema, assertion.unknownFormats)
              if (unsupportedPatterns.length)
                issue(
                  'schema-pattern-unsupported',
                  'Unsupported schema patterns: ' + JSON.stringify(unsupportedPatterns),
                  id
                )
              if (ignoredFormats.length || fallbackPatterns.length)
                report.issues.push({
                  severity: 'warning',
                  capability: 'schema-validation',
                  requestId: id,
                  assertion: assertion.name,
                  message:
                    'Unknown formats: ' +
                    JSON.stringify(ignoredFormats) +
                    '. Standard regular expression fallback: ' +
                    JSON.stringify(fallbackPatterns)
                })
              ajv.compile(normalized)
              schemaDetails = {
                schema: normalized,
                modern:
                  normalized?.$schema?.includes('2020-12') ||
                  /"(prefixItems|unevaluatedProperties|unevaluatedItems|dependentSchemas)"/.test(
                    JSON.stringify(normalized)
                  ),
                formats: [...(assertion.unknownFormats || []), ...ignoredFormats]
              }
            } catch (error) {
              unsupported(
                report,
                options,
                op,
                assertion.name,
                'Cannot render schema: ' + (error as Error).message
              )
              continue
            }
          }
          assertions.push({
            ...assertion,
            ...(assertion.type === 'body' ? { parts: parts(assertion.path) } : {}),
            ...schemaDetails
          })
        }
        for (const assertion of item.runtime?.assertions || []) {
          if (assertion.disabled) continue
          if (
            assertion.expression === 'res.status' &&
            assertion.operator === 'eq' &&
            /^\d+$/.test(assertion.value || '')
          ) {
            assertions.push({
              type: 'status',
              name: assertion.description || 'HTTP status',
              code: Number(assertion.value)
            })
          } else
            unsupported(
              report,
              options,
              op,
              assertion.description || assertion.expression,
              'Unsupported OpenCollection assertion: ' + assertion.expression
            )
        }
        if (op.skippedSchemaValidation)
          report.issues.push({
            severity: 'warning',
            capability: 'schema-validation',
            requestId: id,
            message: 'Schema validation skipped: ' + op.skippedSchemaValidation
          })
        requests.push({
          name: id.startsWith('req_')
            ? op.source?.path || item.info?.name || id
            : item.info?.name || op.source?.path || id,
          schemaName: op.source?.operationId || op.source?.path || item.info?.name || id,
          folderPath,
          method: http.method,
          url,
          pathValues,
          query: (http.params || []).filter((p: any) => p.type === 'query'),
          headers: [...(defaults.headers || []), ...(http.headers || [])],
          auth,
          body: bodySpec,
          variables: { ...variables(defaults.variables), ...variables(item.runtime?.variables) },
          timeout:
            typeof settings.timeout === 'number' && settings.timeout > 0 ? settings.timeout : 30000,
          followRedirects: settings.followRedirects === true,
          maxRedirects: typeof settings.maxRedirects === 'number' ? settings.maxRedirects : 5,
          assertions,
          assignments: op.variableAssignments.map(a => ({ ...a, parts: parts(a.path) }))
        })
      })
    }
    visit(root.items, [], { ...root.request, variables: [] })
    finish(report)
    const files = generateVitestFiles(
      collection.metadata.name,
      variables(root.request?.variables),
      environments,
      requests
    )
    return { data: { files }, report }
  }
}
