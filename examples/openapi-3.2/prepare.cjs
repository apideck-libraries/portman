const fs = require('node:fs')
const path = require('node:path')
const YAML = require('yaml')

const output = process.argv[2]
if (!output) {
  console.error('Usage: node examples/openapi-3.2/prepare.cjs <output.yaml>')
  process.exit(1)
}

const document = YAML.parse(
  fs.readFileSync(path.join(__dirname, 'scalar-galaxy.upstream.yaml'), 'utf8')
)

// Keep a small, runnable subset with QUERY and the custom COPY operation.
document.paths = Object.fromEntries(
  ['/planets', '/planets/{planetId}'].map(key => [key, document.paths[key]])
)
// Demonstrate one supported authentication scheme instead of the upstream alternatives.
document.security = [{ bearerAuth: [] }]
for (const item of Object.values(document.paths)) {
  for (const operation of [
    ...Object.entries(item)
      .filter(([method]) => method !== 'additionalOperations')
      .map(([, value]) => value),
    ...Object.values(item.additionalOperations || {})
  ]) {
    if (!operation || typeof operation !== 'object') continue
    // Let Portman generate the checks for this example.
    delete operation['x-post-response']
  }
}
fs.writeFileSync(output, YAML.stringify(document))
