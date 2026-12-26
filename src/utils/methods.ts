// https://github.com/OAI/OpenAPI-Specification/blob/master/versions/3.0.2.md#pathItemObject
export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD', 'TRACE']

export const DEFAULT_EXCLUDED_FUZZ_METHODS = ['OPTIONS', 'HEAD']

export const getUnsupportedMethods = (
  supportedMethods: string[],
  methods: string[] = METHODS,
  excludeMethods: string[] = DEFAULT_EXCLUDED_FUZZ_METHODS
): string[] => {
  const supported = new Set(supportedMethods.map(method => method.toUpperCase()))
  const excluded = new Set(excludeMethods.map(method => method.toUpperCase()))
  return [...new Set(methods.map(method => method.toUpperCase()))].filter(
    method => !supported.has(method) && !excluded.has(method)
  )
}
