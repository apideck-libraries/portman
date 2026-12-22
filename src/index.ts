/* eslint-disable @typescript-eslint/no-var-requires*/
// yarn ts-node ./src/index.ts -l ./src/specs/crm.yml
// yarn ts-node ./src/index.ts -u https://specs.apideck.com/crm.yml
import { NewmanRunOptions } from 'newman'
import { PortmanOptions } from 'types'
import yargs from 'yargs'
import { Portman } from './Portman'
import { ensureInteractiveInit, promptInit } from './utils/promptInit'
import { OpenApiFormatter } from './oas'

require('dotenv').config()
;(async () => {
  let options = yargs
    .usage('Usage: -u <url> -l <local> -b <baseUrl> -t <includeTests>')
    .option('pipeline', {
      describe: 'Generation pipeline',
      choices: ['opencollection', 'legacy'],
      default: 'opencollection'
    })
    .option('format', {
      describe: 'Output collection format',
      choices: ['postman', 'opencollection', 'bruno', 'http'],
      default: 'postman'
    })
    .option('layout', {
      describe: 'OpenCollection file layout',
      choices: ['bundled', 'directory'],
      default: 'bundled'
    })
    .option('compatibility', {
      describe: 'Output compatibility policy',
      choices: ['strict', 'warn'],
      default: 'strict'
    })
    .option('conversionReport', {
      describe: 'Write the structured conversion report to a JSON file',
      type: 'string'
    })
    .option('u', {
      alias: 'url',
      describe: 'URL of OAS to port to Postman collection',
      type: 'string'
    })
    .option('l', {
      alias: 'local',
      describe: 'Use local OAS to port to Postman collection',
      type: 'string'
    })
    .option('b', {
      alias: 'baseUrl',
      describe: 'Override spec baseUrl to use in Postman',
      type: 'string'
    })
    .option('o', {
      alias: 'output',
      describe: 'Write the Postman collection to an output file',
      type: 'string'
    })
    .option('n', {
      alias: 'runNewman',
      describe: 'Run Newman on newly created collection',
      type: 'boolean'
    })
    .option('checkTls', {
      alias: 'checkTls',
      describe: 'Test the base URL for post-quantum TLS key exchange (X25519MLKEM768)',
      type: 'boolean'
    })
    .option('newmanRunOptions', {
      describe: 'JSON stringified object to pass options for configuring Newman',
      type: 'string'
    })
    .option('newmanOptionsFile', {
      describe: 'Path/URL to Newman options file to pass options for configuring Newman',
      type: 'string'
    })
    .option('jsonReport', {
      describe: 'Write a machine-readable JSON report of the Newman run to this file path',
      type: 'string'
    })
    .option('runPortman', {
      describe: 'Execute requests and assertions with the native Portman runner',
      type: 'boolean'
    })
    .option('portmanReport', {
      describe: 'Write the native Portman run report to this file path',
      type: 'string'
    })
    .option('portmanEnvironment', {
      describe: 'Select the OpenCollection environment for native execution',
      type: 'string'
    })
    .option('portmanTimeout', {
      describe: 'Default native request timeout in milliseconds',
      type: 'number'
    })
    .option('d', {
      alias: 'newmanIterationData',
      describe: 'Iteration data to run Newman with newly created collection',
      type: 'string'
    })
    .option('localPostman', {
      describe: 'Use local Postman collection, skips OpenAPI conversion',
      type: 'string'
    })
    .option('syncPostman', {
      alias: 'syncPostman',
      describe: 'Upload generated collection to Postman, after conversion',
      type: 'boolean'
    })
    .option('postmanFastSync', {
      describe: 'Postman sync creates new collection (new UID), instead of update',
      type: 'boolean'
    })
    .option('postmanRefreshCache', {
      describe: 'Postman sync will refresh all local cached Postman API data',
      type: 'boolean'
    })
    .option('p', {
      alias: 'postmanUid',
      describe: 'Postman collection UID to upload with the generated Postman collection',
      type: 'string'
    })
    .option('postmanWorkspaceName', {
      describe: 'Postman Workspace name to target the upload of the generated Postman collection',
      type: 'string'
    })
    .option('uploadOnly', {
      alias: 'uploadOnly',
      describe: 'Upload generated collection to Postman',
      type: 'boolean'
    })
    .option('ignoreCircularRefs', {
      alias: 'ignoreCircularRefs',
      describe: 'Ignore circular references in OpenAPI spec (default: false)',
      type: 'boolean'
    })
    .option('t', {
      alias: 'includeTests',
      describe: 'Inject Portman test suite (default: true)',
      type: 'boolean'
    })
    .option('bundleContractTests', {
      describe: 'Bundle Portman contract tests in a separate folder in Postman (default: false)',
      type: 'boolean'
    })
    .option('c', {
      alias: 'portmanConfigFile',
      describe: 'Path/URL to Portman settings config file (portman-config.json)',
      type: 'string'
    })
    .option('s', {
      alias: 'postmanConfigFile',
      describe: 'Path to openapi-to-postman config file (postman-config.json)',
      type: 'string'
    })
    .option('filterFile', {
      describe: 'Path/URL to openapi-format config file (oas-format-filter.json)',
      type: 'string'
    })
    .option('oaOutput', {
      describe: 'Write the (filtered) OpenAPI file to an output file',
      type: 'string'
    })
    .option('collectionName', {
      describe: 'Overwrite OpenAPI title to set the Postman collection name',
      type: 'string'
    })
    .option('envFile', {
      describe: 'Path to the .env file to inject environment variables',
      type: 'string'
    })
    .option('cliOptionsFile', {
      describe: 'Path to Portman CLI options file',
      type: 'string'
    })
    .option('logAssignVariables', {
      describe: 'Toggle logging of assigned variables',
      type: 'boolean'
    })
    .option('warn', {
      describe: 'Toggle warnings for missing openApiOperationIds',
      type: 'boolean'
    })
    .option('init', {
      describe: 'Initialize Portman and generate a Portman CLI configuration file',
      type: 'boolean'
    })
    .option('extraUnknownFormats', {
      describe: 'Add extra unknown formats to json schema tests',
      type: 'array'
    })
    .option('syncPostmanCollectionIds', {
      describe: `Synchronises the IDs of newly created postman collections with those already on Postman, 
        useful when you want to use Postman pull request (default: false)`,
      type: 'boolean'
    })
    .strict().argv as PortmanOptions

  let cliOptions: Partial<PortmanOptions> = {}

  if (options.init) {
    ensureInteractiveInit()
    console.log(
      '\x1b[32m',
      `
    ██████╗  ██████╗ ██████╗ ████████╗███╗   ███╗ █████╗ ███╗   ██╗
    ██╔══██╗██╔═══██╗██╔══██╗╚══██╔══╝████╗ ████║██╔══██╗████╗  ██║
    ██████╔╝██║   ██║██████╔╝   ██║   ██╔████╔██║███████║██╔██╗ ██║
    ██╔═══╝ ██║   ██║██╔══██╗   ██║   ██║╚██╔╝██║██╔══██║██║╚██╗██║
    ██║     ╚██████╔╝██║  ██║   ██║   ██║ ╚═╝ ██║██║  ██║██║ ╚████║
    ╚═╝      ╚═════╝ ╚═╝  ╚═╝   ╚═╝   ╚═╝     ╚═╝╚═╝  ╚═╝╚═╝  ╚═══╝

    `
    )
    await promptInit()
    process.exit()
  }

  // Initialize
  const oaf = new OpenApiFormatter()

  // Load CLI options file
  if (options.cliOptionsFile) {
    try {
      const cliOptionsFilePath = options.cliOptionsFile
      cliOptions = (await oaf.parseFile(cliOptionsFilePath)) as PortmanOptions
    } catch (err) {
      console.error(
        '\x1b[31m',
        'Portman CLI Config error - no such file or directory "' + options.cliOptionsFile + '"'
      )
      process.exit(1)
    }
  }

  cliOptions.newmanOptionsFile = options?.newmanOptionsFile
    ? options.newmanOptionsFile
    : cliOptions.newmanOptionsFile
  if (cliOptions.newmanOptionsFile) {
    try {
      const newmanOptionsFilePath = cliOptions.newmanOptionsFile
      cliOptions.newmanRunOptions = (await oaf.parseFile(
        newmanOptionsFilePath
      )) as unknown as NewmanRunOptions
    } catch (err) {
      console.error(
        '\x1b[31m',
        'Newman Options error - no such file or directory "' + options.newmanOptionsFile + '"'
      )
      process.exit(1)
    }
  }

  if (options.newmanRunOptions) {
    try {
      const newmanRunOptionsArg = JSON.parse(options.newmanRunOptions as string)
      options.newmanRunOptions = cliOptions?.newmanRunOptions
        ? { ...(cliOptions.newmanRunOptions as NewmanRunOptions), ...newmanRunOptionsArg }
        : newmanRunOptionsArg
    } catch (error) {
      console.error('\x1b[31m', 'Portman CLI Config error - newmanRunOptions: ' + error + '"')
      process.exit(1)
    }
  }

  // Merge CLI configuration file with CLI parameters
  options = { ...cliOptions, ...options }

  if (
    options.portmanReport !== undefined &&
    (!options.portmanReport || options.portmanReport === '-')
  ) {
    console.error('Portman CLI Config error - portmanReport requires a file path')
    process.exit(1)
  }
  if (options.portmanReport && !options.runPortman) {
    console.error('Portman CLI Config error - portmanReport requires runPortman')
    process.exit(1)
  }
  if (options.jsonReport !== undefined) {
    if (!options.jsonReport || options.jsonReport === '-') {
      // stdout is shared with the Newman CLI reporter, so the report is only written to a file
      console.error('\x1b[31m', 'Portman CLI Config error - jsonReport requires a file path')
      process.exit(1)
    }
    if (!options.runNewman) {
      console.warn('\x1b[33m', 'Portman CLI - jsonReport is ignored without runNewman')
    }
  }

  // Load all Portman CLI options & configuration files
  const oaUrl = options?.url || ''
  const oaLocal = options?.local || ''
  const baseUrl = options?.baseUrl
  const includeTests = options?.includeTests ?? true
  const bundleContractTests = options?.bundleContractTests ?? false
  const runNewman = options?.runNewman
  const newmanData = options?.newmanIterationData || ''
  const syncToPostman = options?.syncPostman || false
  const portmanConfigFile = options?.portmanConfigFile
  const portmanConfigPath =
    options?.portmanConfigFile ?? __dirname + '/../portman-config.default.json'
  const postmanConfigFile = options?.postmanConfigFile
  const postmanConfigPath =
    options?.postmanConfigFile ?? __dirname + '/../postman-config.default.json'
  const envFile = options?.envFile || '.env'
  const filterFile = options.filterFile
  const oaOutput = options.oaOutput || ''
  const collectionName = options.collectionName || ''
  const logAssignVariables = options?.logAssignVariables
  const warn = options?.warn || true
  const extraUnknownFormats = options?.extraUnknownFormats || []
  const syncPostmanCollectionIds = options?.syncPostmanCollectionIds || false

  const portman = new Portman({
    ...options,
    oaUrl,
    oaLocal,
    baseUrl,
    includeTests,
    bundleContractTests,
    runNewman,
    newmanIterationData: newmanData,
    syncPostman: syncToPostman,
    portmanConfigFile,
    portmanConfigPath,
    postmanConfigFile,
    postmanConfigPath,
    envFile,
    filterFile,
    oaOutput,
    collectionName,
    logAssignVariables,
    warn,
    extraUnknownFormats,
    syncPostmanCollectionIds
  })

  if (options.uploadOnly) {
    // Upload only, skip all the rest
    await portman.uploadOnly()
  } else {
    // Run full portman conversion
    try {
      if (options.pipeline === 'legacy') {
        if (options.runPortman)
          throw new Error('Native execution requires the OpenCollection pipeline')
        if (options.format !== 'postman')
          throw new Error('The legacy pipeline only supports Postman output')
        await portman.run()
      } else {
        await portman.runOpenCollection()
      }
    } catch (error) {
      console.error('Portman error:', (error as Error).message)
      process.exitCode = 1
    }
  }
})()
