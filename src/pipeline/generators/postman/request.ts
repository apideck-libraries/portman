import { authToPostman, postmanDescription } from './auth'
import { postmanJsonTemplate } from '../../utils/jsonTemplates'
import { STATUS_CODES } from 'http'
import { Url } from 'postman-collection'
import { sourcePathTemplate } from '../../utils/pathParameters'

export function toPostmanRequest(
  input: unknown,
  sourcePath?: string,
  pathAliases: Record<string, string> = {}
): any {
  const http = input as any
  const template = sourcePathTemplate(http.url || '', sourcePath)
  // Postman's :name syntax only works for a complete path segment.
  const postmanUrl = template.replace(
    /(?<!\{)\{([^{}]+)\}(?!\})/g,
    (_: string, name: string, offset: number) => {
      const wholeSegment =
        template[offset - 1] === '/' &&
        (offset + name.length + 2 === template.length || template[offset + name.length + 2] === '/')
      return wholeSegment ? ':' + name : '{{' + (pathAliases[name] || name) + '}}'
    }
  )
  const url: any = new Url(postmanUrl).toJSON()
  const consumed = { query: new Set<number>(), variable: new Set<number>() }
  for (const param of http.params || []) {
    if (
      param.type === 'path' &&
      postmanUrl.includes('{{' + (pathAliases[param.name] || param.name) + '}}')
    )
      continue
    const target: 'variable' | 'query' = param.type === 'path' ? 'variable' : 'query'
    url[target] ||= []
    const index = url[target].findIndex(
      (p: any, i: number) => p.key === param.name && !consumed[target].has(i)
    )
    const existing = index >= 0 ? url[target][index] : undefined
    if (existing) {
      existing.value = param.value
      existing.disabled = param.disabled
      if (param.description) existing.description = postmanDescription(param.description)
      consumed[target].add(index)
    } else {
      url[target].push({
        key: param.name,
        value: param.value,
        disabled: param.disabled,
        ...(param.description ? { description: postmanDescription(param.description) } : {})
      })
      consumed[target].add(url[target].length - 1)
    }
  }
  const request: any = {
    method: http.method,
    url,
    header: (http.headers || []).map((h: any) => ({
      key: h.name,
      value: h.value,
      disabled: h.disabled,
      ...(h.description ? { description: postmanDescription(h.description) } : {})
    }))
  }
  const auth = authToPostman(http.auth)
  if (auth) request.auth = auth
  const body = Array.isArray(http.body)
    ? (http.body.find((v: any) => v.selected) || http.body[0])?.body
    : http.body
  if (body && ['json', 'text', 'xml', 'sparql'].includes(body.type)) {
    request.body = {
      mode: 'raw',
      raw: body.type === 'json' ? postmanJsonTemplate(body.data) : body.data,
      options: { raw: { language: body.type === 'text' ? 'text' : body.type } }
    }
  } else if (body?.type === 'form-urlencoded') {
    request.body = {
      mode: 'urlencoded',
      urlencoded: body.data.map((v: any) => ({ key: v.name, value: v.value, disabled: v.disabled }))
    }
  } else if (body?.type === 'multipart-form') {
    request.body = {
      mode: 'formdata',
      formdata: body.data.map((v: any) => ({
        key: v.name,
        [v.type === 'file' ? 'src' : 'value']: v.value,
        type: v.type,
        disabled: v.disabled
      }))
    }
  } else if (body?.type === 'file') {
    const file = body.data.find((v: any) => v.selected) || body.data[0]
    if (!file) throw new Error('File body has no file')
    request.body = { mode: 'file', file: { src: file.filePath } }
  } else if (body) throw new Error('Unsupported request body type: ' + body.type)
  return request
}

export function toPostmanResponse(input: unknown, request: unknown, name: string): any {
  const example = input as any
  const http = request as any
  const response = example.response || {}
  const body = response.body
  return {
    name,
    originalRequest: toPostmanRequest({
      method: http.method,
      url: http.url,
      ...example.request
    }),
    // Default responses have no status code.
    ...(response.status
      ? { status: response.statusText || STATUS_CODES[response.status], code: response.status }
      : {}),
    _postman_previewlanguage: body?.type || 'text',
    header: (response.headers || []).map((h: any) => ({ key: h.name, value: h.value })),
    cookie: [],
    ...(body?.data ? { body: body.data } : {})
  }
}
