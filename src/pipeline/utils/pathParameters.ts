import { escapeRegExp } from 'lodash'

// Restore the exact OpenAPI template when the converter has replaced braces
// with ambiguous colon parameters, including multiple parameters per segment.
export function sourcePathTemplate(url: string, sourcePath?: string): string {
  if (!sourcePath) return url
  const converted = sourcePath.replace(/\{([^{}]+)\}/g, ':$1')
  if (!url.endsWith(converted)) return url
  return url.slice(0, -converted.length) + sourcePath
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
