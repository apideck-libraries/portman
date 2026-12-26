import { escapeRegExp } from 'lodash'

// OpenAPI permits a parameter immediately followed by a suffix, as in {id}:cancel.
// Match the complete parameter name so :id never changes :identifier.
export function replacePathParameter(url: string, name: string, value: string): string {
  const escaped = escapeRegExp(name)
  return url
    .replace(new RegExp('/:' + escaped + '(?=[:/?#]|$)', 'g'), () => '/' + value)
    .split('{' + name + '}')
    .join(value)
}
