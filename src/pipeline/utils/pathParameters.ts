import { escapeRegExp } from 'lodash'

// Restore the exact OpenAPI template when the converter has replaced braces
// with ambiguous colon parameters, including multiple parameters per segment.
export function sourcePathTemplate(url: string, sourcePath?: string): string {
  if (!sourcePath) return url
  const converted = sourcePath.replace(/\{([^{}]+)\}/g, ':$1')
  const index = url.lastIndexOf(converted)
  if (index < 0) return url
  const end = index + converted.length
  if (end < url.length && !['/', '?', '#'].includes(url[end])) return url
  return url.slice(0, index) + sourcePath + url.slice(end)
}

// Detect unresolved path placeholders before an HTTP request is sent.
export function unresolvedPathParameter(
  url: string,
  names: string[],
  sourcePath?: string
): string | undefined {
  const literalSegments = new Set((sourcePath || '').split('/').filter(s => !s.includes('{')))
  const path = url
    .replace(/^https?:\/\/[^/]+/i, '')
    .split(/[?#]/)[0]
    .split('/')
    .filter(segment => !literalSegments.has(segment))
    .join('/')
  const braces = /\{([^{}]+)\}/.exec(path)
  if (braces) return braces[1]
  for (const name of names) {
    if (new RegExp(':' + escapeRegExp(name) + '(?![\\w-])').test(path)) return name
  }
  return /(?:^|\/):([A-Za-z_][\w-]*)/.exec(path)?.[1]
}

// OpenAPI permits a parameter immediately followed by a suffix, as in {id}:cancel.
// Match the complete parameter name so :id never changes :identifier.
export function replacePathParameter(url: string, name: string, value: string): string {
  const escaped = escapeRegExp(name)
  return url
    .replace(new RegExp('/:' + escaped + '(?=[:/?#]|$)', 'g'), () => '/' + value)
    .split('{' + name + '}')
    .join(value)
}

// Render the original template before substituting path parameters. Runtime
// execution and portable exports supply their own interpolation and encoding.
export function preparePathParameters(
  url: string,
  params: { type: string; name: string; value: string; disabled?: boolean }[],
  sourcePath: string | undefined,
  render: (value: string) => string,
  encode: (value: string) => string
): string {
  let address = render(sourcePathTemplate(url, sourcePath))
  for (const param of params) {
    if (param.type !== 'path' || param.disabled) continue
    const value = encode(render(param.value))
    const placeholder = '{' + param.name + '}'
    address = address.includes(placeholder)
      ? address.split(placeholder).join(value)
      : replacePathParameter(address, param.name, value)
  }
  return address
}
