import ts from 'typescript'
import { isEqual } from 'lodash'

type Source = { source: string; path?: string[]; value?: unknown }

// Read the assignment expressions emitted by both generators. Unknown expressions
// remain visible in the comparison instead of being treated as equivalent.
export function assignmentSources(code: string, request: unknown): Record<string, Source> {
  const file = ts.createSourceFile(
    'script.js',
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS
  )
  const result: Record<string, Source> = {}
  const scopes: Map<string, ts.Expression>[] = []
  const literal = (node: ts.Node | undefined): string | undefined =>
    node && (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)) ? node.text : undefined
  const resolve = (node: ts.Expression, seen = new Set<string>()): Source => {
    if (ts.isParenthesizedExpression(node)) return resolve(node.expression, seen)
    if (ts.isIdentifier(node)) {
      if (node.text === 'jsonData') return { source: 'response.body', path: [] }
      if (!seen.has(node.text)) {
        seen.add(node.text)
        for (const scope of [...scopes].reverse()) {
          const value = scope.get(node.text)
          if (value) return resolve(value, seen)
        }
      }
    }
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const base = resolve(node.expression, seen)
      const key = ts.isPropertyAccessExpression(node)
        ? node.name.text
        : literal(node.argumentExpression)
      if (base.path && key !== undefined) return { ...base, path: [...base.path, key] }
    }
    if (ts.isCallExpression(node)) {
      const target = node.expression.getText(file)
      let fn: ts.Expression = node.expression
      while (ts.isParenthesizedExpression(fn)) fn = fn.expression
      if (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) {
        let returned: ts.Expression | undefined
        const findReturn = (child: ts.Node): void => {
          if (!returned && ts.isReturnStatement(child) && child.expression)
            returned = child.expression
          if (!returned) ts.forEachChild(child, findReturn)
        }
        if (ts.isBlock(fn.body)) findReturn(fn.body)
        else returned = fn.body
        if (returned) return resolve(returned, seen)
      }
      if (target === 'pm.response.json') return { source: 'response.body', path: [] }
      if (target === 'pm.collectionVariables.get')
        return { source: 'collection.variable', path: [literal(node.arguments[0]) || ''] }
      if (target === 'pm.response.headers.get')
        return {
          source: 'response.header',
          path: [(literal(node.arguments[0]) || '').toLowerCase()]
        }
      if (
        target === 'JSON.parse' &&
        node.arguments[0]?.getText(file).includes('pm.request.body.raw')
      )
        return { source: 'request.body', path: [] }
      if (
        target === 'at' &&
        node.arguments.length === 2 &&
        ts.isArrayLiteralExpression(node.arguments[1])
      ) {
        const base = resolve(node.arguments[0], seen)
        return { ...base, path: node.arguments[1].elements.map(part => literal(part) || '') }
      }
    }
    if (ts.isStringLiteralLike(node)) return { source: 'value', value: node.text }
    if (ts.isNumericLiteral(node)) return { source: 'value', value: Number(node.text) }
    if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword)
      return { source: 'value', value: node.kind === ts.SyntaxKind.TrueKeyword }
    return { source: 'unknown', value: node.getText(file) }
  }
  const visit = (node: ts.Node): void => {
    const scoped = ts.isSourceFile(node) || ts.isBlock(node) || ts.isFunctionLike(node)
    if (scoped) scopes.push(new Map())
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
      scopes[scopes.length - 1].set(node.name.text, node.initializer)
    if (
      ts.isCallExpression(node) &&
      node.expression.getText(file) === 'pm.collectionVariables.set'
    ) {
      const name = literal(node.arguments[0])
      if (name && node.arguments[1]) {
        const source = resolve(node.arguments[1])
        // Legacy embeds request-body values as literals during generation.
        const preceding = code.slice(0, node.getStart(file))
        if (
          source.source === 'value' &&
          /\/\/ pm\.collectionVariables - Set [^\n]* from request body\s*$/.test(preceding)
        )
          source.source = 'request.body'
        if (source.source === 'request.body' && !source.path) {
          try {
            const body = JSON.parse((request as { body?: { raw?: string } }).body?.raw || '{}')
            const matches: string[][] = []
            const find = (value: any, path: string[]) => {
              if (isEqual(value, source.value)) matches.push(path)
              if (value && typeof value === 'object')
                for (const [key, child] of Object.entries(value)) find(child, [...path, key])
            }
            find(body, [])
            if (matches.length === 1) source.path = matches[0]
            else source.value = { ambiguousPaths: matches, value: source.value }
          } catch {
            // Leave the literal visible if the request body cannot be parsed.
          }
        }
        if (source.source === 'request.body' && source.path && 'value' in source)
          delete source.value
        result[name] = source
      }
    }
    ts.forEachChild(node, visit)
    if (scoped) scopes.pop()
  }
  visit(file)
  return result
}
