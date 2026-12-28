import fs from '../../utils/filesystem'
import { parse } from 'yaml'
import path from 'path'

export const exampleOptionFiles = [
  'examples/cli-filtering/portman-cli-options.json',
  'examples/cli-options/portman-cli-options.json',
  'examples/config-references/portman-cli-options.json',
  'examples/portman-globals/portman-cli-options.json',
  'examples/postman-to-k6/portman-cli-options.json',
  'examples/postman-ordering/portman-config.ordering.json',
  'examples/testsuite-assign-overwrite/portman-cli-options.json',
  'examples/testsuite-assign-variables/portman-cli-options.json',
  'examples/testsuite-content-tests/portman-cli-options.json',
  'examples/testsuite-contract-content-types/portman-cli-options.json',
  'examples/testsuite-contract-tests/portman-cli-options.json',
  'examples/testsuite-fuzzing-tests/portman-cli-options.json',
  'examples/testsuite-overwrites/portman-cli-options.json',
  'examples/testsuite-pre-request-scripts/portman-cli-options.json',
  'examples/testsuite-variation-content-types/portman-cli-options.json',
  'examples/testsuite-variation-tests/portman-cli-options.json'
]

export function exampleOptions(file: string): Record<string, any> {
  const options =
    file === 'examples/postman-ordering/portman-config.ordering.json'
      ? { local: 'examples/postman-ordering/crm.yml', portmanConfigFile: file, includeTests: false }
      : /\.ya?ml$/i.test(file)
        ? parse(fs.readFileSync(file, 'utf8'))
        : fs.readJsonSync(file)
  const dir = path.dirname(path.resolve(file))
  // Use the checked-in source for the remote filtering example in offline CI.
  if (file === 'examples/cli-filtering/portman-cli-options.json') {
    options.local = path.join(dir, 'crm.yml')
    delete options.url
    delete options.oaOutput
  }
  for (const key of [
    'local',
    'output',
    'newmanIterationData',
    'newmanOptionsFile',
    'localPostman',
    'portmanConfigFile',
    'postmanConfigFile',
    'filterFile',
    'oaOutput',
    'envFile'
  ]) {
    const value = options[key]
    if (typeof value !== 'string' || !value || /^https?:/.test(value)) continue
    options[key] = fs.existsSync(path.resolve(value))
      ? path.resolve(value)
      : path.resolve(dir, value)
  }
  return options
}
