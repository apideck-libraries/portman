import $RefParser from '@apidevtools/json-schema-ref-parser'
import type { OpenApiDocument } from '../core/model'
import { pathOperations } from '../utils/openapiOperations'

export interface OpenApiFileOptions {
  ignoreCircularRefs?: boolean
  serverBase?: string
}

// The ref parser blocks private URLs by default. Allow an explicitly supplied
// loopback origin for local development without allowing other private origins.
function localSourceResolver(source: string) {
  let url: URL
  try {
    url = new URL(source)
  } catch {
    return undefined
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !/^(localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i.test(url.hostname) ||
    url.username ||
    url.password
  )
    return undefined
  const origin = url.origin
  return {
    localSource: {
      order: 1,
      canRead: (file: { url: string }) => {
        try {
          const target = new URL(file.url)
          return target.origin === origin && !target.username && !target.password
        } catch {
          return false
        }
      },
      read: async (file: { url: string }) => {
        const signal = AbortSignal.timeout(60000)
        let target = new URL(file.url)
        let response: Response
        for (let redirects = 0; ; redirects++) {
          if (target.origin !== origin || target.username || target.password)
            throw new Error('Local OpenAPI redirect must stay on the supplied origin')
          response = await fetch(target, { redirect: 'manual', signal })
          if (![301, 302, 303, 307, 308].includes(response.status)) break
          const location = response.headers.get('location')
          await response.body?.cancel()
          if (!location || redirects >= 5) throw new Error('Invalid local OpenAPI redirect')
          target = new URL(location, target)
        }
        if (!response.ok || !response.body) {
          await response.body?.cancel()
          throw new Error('Unable to read local OpenAPI reference: HTTP ' + response.status)
        }
        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        const chunks: string[] = []
        let length = 0
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          length += value.byteLength
          if (length > 50 * 1024 * 1024) {
            await reader.cancel()
            throw new Error('Local OpenAPI reference exceeds 50 MiB')
          }
          chunks.push(decoder.decode(value, { stream: true }))
        }
        chunks.push(decoder.decode())
        return chunks.join('')
      }
    }
  }
}

// Relative server URLs in a remotely hosted description use its retrieval URL.
// Keep server template variables intact when URL resolves the address.
function resolveRemoteServers(document: any, source: string): void {
  if (!/^https?:\/\//i.test(source)) return
  const resolve = (servers: any[]) => {
    for (const server of Array.isArray(servers) ? servers : []) {
      if (typeof server?.url !== 'string' || /^[a-z][a-z\d+.-]*:/i.test(server.url)) continue
      const tokens: string[] = []
      const masked = server.url.replace(/\{[^{}]+\}/g, (token: string) => {
        tokens.push(token)
        return 'portmantemplate' + (tokens.length - 1) + 'x'
      })
      let url = new URL(masked, source).toString()
      tokens.forEach((token, index) => {
        url = url.replace('portmantemplate' + index + 'x', token)
      })
      server.url = url
    }
  }
  resolve(document.servers)
  for (const item of Object.values(document.paths || {}) as any[]) {
    resolve(item?.servers)
    for (const operation of Object.values(item || {}) as any[]) resolve(operation?.servers)
    for (const operation of Object.values(item?.additionalOperations || {}) as any[])
      resolve(operation?.servers)
  }
}

// Fail explicitly for 3.2 features the current converter cannot represent.
export function checkOpenApiFeatures(input: unknown): void {
  const document = input as any
  if (!/^3\.2\./.test(String(document?.openapi || ''))) return
  if (document.$self) throw new Error('OpenAPI 3.2 $self resolution is not supported yet')
  for (const [path, item] of Object.entries(document.paths || {}) as [string, any][]) {
    const operations = pathOperations(item).map(entry => entry.operation)
    const parameters = [
      ...(item?.parameters || []),
      ...operations.flatMap(op => op?.parameters || [])
    ]
    if (parameters.some(param => param?.in === 'querystring'))
      throw new Error('OpenAPI 3.2 querystring parameters are not supported yet: ' + path)
    for (const operation of operations) {
      const contents = [
        operation?.requestBody?.content,
        ...Object.values(operation?.responses || {}).map((response: any) => response?.content)
      ]
      if (
        contents.some(content =>
          Object.values(content || {}).some((media: any) => media?.itemSchema)
        )
      )
        throw new Error('OpenAPI 3.2 streaming itemSchema is not supported yet: ' + path)
    }
  }
}

/** Load JSON or YAML and resolve references without Swagger Parser's version gate. */
export async function loadOpenApiFile(
  source: string,
  options: OpenApiFileOptions = {}
): Promise<OpenApiDocument> {
  const parser = new $RefParser()
  const resolve = localSourceResolver(source)
  const parsed = (await parser.parse(source, resolve ? { resolve } : undefined)) as any
  if (!parsed || (!/^3\.\d+\.\d+/.test(String(parsed.openapi || '')) && parsed.swagger !== '2.0'))
    throw new Error('Expected an OpenAPI 3.x or Swagger 2.0 document')
  if (!parsed.info?.title) throw new Error('OpenAPI title is required')
  if (!parsed.paths || typeof parsed.paths !== 'object' || Array.isArray(parsed.paths))
    throw new Error('OpenAPI paths object is required to generate a Portman collection')
  // A 3.2 $self changes the base URI for references. Reject it until supported.
  if (/^3\.2\./.test(parsed.openapi || '') && parsed.$self)
    throw new Error('OpenAPI 3.2 $self resolution is not supported yet')
  const document = (await parser.dereference(source, parsed, {
    ...(resolve ? { resolve } : {}),
    dereference: { circular: options.ignoreCircularRefs ? 'ignore' : false }
  })) as any
  checkOpenApiFeatures(document)
  resolveRemoteServers(document, options.serverBase || source)
  return document as OpenApiDocument
}
