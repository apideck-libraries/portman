import * as terminalColor from './utils/terminalColors'
import {
  checkTls,
  formatTlsResult,
  resolveTlsTarget,
  TlsCheckResult
} from './application/tls/checkTls'
import * as Either from 'fp-ts/lib/Either'
import fs from './utils/filesystem'
import { config as loadDotenv } from 'dotenv'
import path from 'path'
import { Collection, CollectionDefinition, Item, ItemGroup, Version } from 'postman-collection'
import {
  CollectionWriter,
  IntegrationTestWriter,
  renamePostmanCollection,
  warnNewmanExternal,
  stripResponseExamples,
  TestSuite,
  VariationWriter,
  writeRawReplacements
} from './application'
import { clearTmpDirectory, createPortmanTmpRoot, createPortmanTmpRootSync, getConfig } from './lib'
import { OpenApiFormatter, OpenApiParser } from './oas'
import { PostmanParser } from './postman'
import { IOpenApiToPostmanConfig, OpenApiToPostmanService, PostmanSyncService } from './services'
import { PortmanConfig, PortmanTestTypes, Track } from './types'
import { PortmanOptions } from './types/PortmanOptions'
import { validate } from './utils/PortmanConfig.validator'
import { PortmanError } from './utils/PortmanError'
import { changeCase } from 'openapi-format'
import _ from 'lodash'
import {
  CollectionPipeline,
  CompatibilityError,
  ExportOptions,
  ExportResult,
  InputConverter,
  executePortmanCollection,
  NativeRunOptions,
  NativeRunReport,
  OpenApiDocument,
  OperationReference,
  OutputPlugin,
  PortmanCollection
} from './pipeline'
import type { OpenCollection } from '@opencollection/types'
import {
  nativeCliReporter,
  printNativeBanner,
  printNativeSummary
} from './pipeline/execution/nativeReporter'
import { loadOpenApiFile } from './pipeline/input/loadOpenApi'

export class Portman {
  config: PortmanConfig
  options: PortmanOptions
  oasParser: OpenApiParser
  postmanParser: PostmanParser
  postmanCollection: Collection
  portmanCollection: CollectionDefinition
  testSuite: TestSuite
  variationWriter: VariationWriter
  integrationTestWriter: IntegrationTestWriter
  postmanSyncService: PostmanSyncService
  consoleLine: string

  public collectionFile: string
  portmanTmpRoot: string

  private readonly pipeline = new CollectionPipeline()

  constructor(options: PortmanOptions = {}) {
    this.options = options
    this.consoleLine = process.stdout.columns ? '='.repeat(process.stdout.columns) : '='.repeat(80)
  }

  async ensurePortmanTmpRoot(): Promise<string> {
    if (!this.portmanTmpRoot) this.portmanTmpRoot = await createPortmanTmpRoot()
    for (const directory of ['working', 'converted', 'newman']) {
      await fs.ensureDir(path.join(this.portmanTmpRoot, directory))
    }
    return this.portmanTmpRoot
  }

  loadOpenApi(document: OpenApiDocument): void {
    this.pipeline.loadOpenApi(document)
  }
  loadOpenCollection(
    collection: OpenCollection,
    sources: Record<string, OperationReference> = {},
    document?: OpenApiDocument
  ): void {
    this.pipeline.loadOpenCollection(collection, sources, document)
  }
  convert(
    options: Record<string, unknown> = {},
    baseUrl?: string,
    converter?: InputConverter
  ): PortmanCollection {
    return this.pipeline.convert(options, baseUrl, converter)
  }
  enrich(config: PortmanConfig, includeTests = true): PortmanCollection {
    return this.pipeline.enrich(config, includeTests, this.options.extraUnknownFormats)
  }
  getOpenApi(): OpenApiDocument | undefined {
    return this.pipeline.getOpenApi()
  }
  getOpenCollection(): OpenCollection | undefined {
    return this.pipeline.getOpenCollection()
  }
  getPortmanCollection(): PortmanCollection | undefined {
    return this.pipeline.getPortmanCollection()
  }
  export(options: ExportOptions): ExportResult {
    return this.pipeline.export({
      logAssignVariables: this.options.logAssignVariables,
      ...options
    })
  }
  async execute(options: NativeRunOptions = {}): Promise<NativeRunReport> {
    const collection = this.getPortmanCollection()
    if (!collection) throw new Error('Enrich the collection before execution')
    return executePortmanCollection(collection, options)
  }
  registerOutputPlugin(format: string, plugin: OutputPlugin): void {
    this.pipeline.registerOutputPlugin(format, plugin)
  }

  async runOpenCollection(): Promise<void> {
    if (!(await this.prepareOpenCollection())) return
    const format = this.options.format || 'postman'
    const layout = this.options.layout || 'bundled'
    const compatibility = this.options.compatibility
    const result = await this.writeOpenCollectionOutput(format, layout, compatibility)
    const nativeFailure = await this.runOpenCollectionIntegrations(
      format,
      result,
      compatibility || 'strict'
    )
    if (this.portmanTmpRoot) await clearTmpDirectory(path.join(this.portmanTmpRoot, 'working'))
    console.log('Collection written to: ' + this.collectionFile)
    if (nativeFailure) throw nativeFailure
  }

  private async prepareOpenCollection(): Promise<boolean> {
    if (this.options.localPostman) {
      throw new Error('localPostman requires the v1 pipeline. Select --pipeline v1.')
    }
    await this.before()
    if (!this.config) return false
    const { oaLocal, oaUrl, filterFile, oaOutput, ignoreCircularRefs, collectionName } =
      this.options
    const source = oaLocal ? path.resolve(oaLocal) : oaUrl
    if (!source) throw new Error('Error initializing OpenApi Spec.')
    let input = source
    if (filterFile) {
      input = oaOutput || path.join(this.portmanTmpRoot, 'converted', 'filtered.yml')
      fs.outputFileSync(input, '', 'utf8')
      await new OpenApiFormatter().filter({ inputFile: source, filterFile, outputFile: input })
    }
    const document = await loadOpenApiFile(input, { ignoreCircularRefs, serverBase: source })
    if (collectionName) document.info.title = collectionName
    this.loadOpenApi(document)
    const converterConfig = this.options.postmanConfigPath
      ? fs.readJsonSync(this.options.postmanConfigPath)
      : {}
    this.convert(converterConfig, this.options.baseUrl)
    const config: PortmanConfig = JSON.parse(JSON.stringify(this.config))
    if (this.options.envFile) {
      loadDotenv({ path: path.resolve(this.options.envFile) })
      const variables = ((config.globals ||= {}).collectionVariables ||= {})
      for (const [key, value] of Object.entries(process.env)) {
        if (key.startsWith('PORTMAN_') && value !== undefined) {
          variables[changeCase(key.slice(8), config.globals.variableCasing || 'camelCase')] = value
        }
      }
    }
    if (this.options.baseUrl !== undefined) {
      ;((config.globals ||= {}).collectionVariables ||= {}).baseUrl = this.options.baseUrl
    }
    this.enrich(config, this.options.includeTests !== false)
    if (this.options.bundleContractTests) this.pipeline.bundleContractTests()
    return true
  }

  private async writeOpenCollectionOutput(
    format: string,
    layout: 'bundled' | 'directory',
    compatibility?: 'strict' | 'warn'
  ): Promise<ExportResult> {
    let result: ExportResult
    try {
      result = this.export({ format, layout, compatibility })
    } catch (error) {
      if (error instanceof CompatibilityError && this.options.conversionReport) {
        await fs.outputJson(this.options.conversionReport, error.report, { spaces: 2 })
      }
      throw error
    }
    if (this.options.conversionReport) {
      await fs.outputJson(this.options.conversionReport, result.report, { spaces: 2 })
    }
    for (const issue of result.report.issues) {
      console.warn(
        'Portman ' +
          issue.severity +
          ': ' +
          issue.message +
          (issue.requestId ? ' [' + issue.requestId + ']' : '')
      )
    }
    const name = this.getPortmanCollection()?.metadata.name || 'portman-collection'
    const artifactWriter = this.pipeline.outputArtifact(format)
    const exportOptions = { format, layout, compatibility }
    const extension = artifactWriter.extension(exportOptions)
    this.collectionFile =
      this.options.output ||
      path.join(this.portmanTmpRoot, 'converted', changeCase(name, 'camelCase') + extension)
    await artifactWriter.write(result.data, this.collectionFile, exportOptions)
    return result
  }

  private async runOpenCollectionIntegrations(
    format: string,
    result: ExportResult,
    compatibility: 'strict' | 'warn'
  ): Promise<Error | undefined> {
    // Existing integrations consume a Postman artifact at their boundary.
    const outputFile = this.collectionFile
    if (this.options.syncPostman) {
      const postman =
        format === 'postman' ? result : this.export({ format: 'postman', compatibility })
      this.portmanCollection = new Collection(postman.data as any).toJSON()
      if (format !== 'postman') {
        this.collectionFile = path.join(this.portmanTmpRoot, 'working', 'postman-integration.json')
        await fs.outputJson(this.collectionFile, this.portmanCollection)
      }
    }
    let nativeFailure: Error | undefined
    try {
      await this.checkTlsSuite(this.getOpenApi())
      if (this.options.runPortman) {
        printNativeBanner()
        const report = await this.execute({
          environment: this.options.portmanEnvironment,
          timeoutMs: this.options.portmanTimeout,
          followRedirects: this.options.portmanFollowRedirects,
          ...nativeCliReporter()
        })
        if (this.options.portmanReport)
          await fs.outputJson(this.options.portmanReport, report, { spaces: 2 })
        printNativeSummary(report)
        if (report.summary.failed)
          nativeFailure = new Error(
            'Portman native run failed for ' + report.summary.failed + ' request(s)'
          )
      }
      await this.runNewmanSuite()
      if (this.options.syncPostman) {
        await this.syncCollectionToPostman()
      }
    } finally {
      this.collectionFile = outputFile
    }
    return nativeFailure
  }

  async run(): Promise<void> {
    await this.before()
    if (!this.config) return

    try {
      await this.parseOpenApiSpec()
    } catch (err) {
      const message = err.toString()
      console.error('\x1b[31m', `OAS File Error - Unable to process the OpenAPI file.`)
      console.error('\x1b[31m', message)
      console.error('\x1b[31m', this.consoleLine)
      process.exit(1)
    }

    await this.convertToPostmanCollection()
    this.injectTestSuite()
    this.injectVariationTests()
    this.injectVariationOverwrites()
    this.injectIntegrationTests()
    this.moveContractTestsToFolder()
    this.writePortmanCollectionToFile()
    await this.checkTlsSuite()
    await this.runNewmanSuite()
    await this.syncCollectionToPostman()

    return await this.after()
  }

  async uploadOnly(): Promise<void> {
    const localPostman = this.options.output || ''
    if (localPostman === '') {
      throw new Error(`Loading ${localPostman} failed.`)
    }
    this.options.syncPostman = true

    await this.before()

    try {
      const postmanJson = path.resolve(localPostman)
      this.portmanCollection = new Collection(
        JSON.parse(fs.readFileSync(postmanJson, 'utf8').toString())
      )
      await this.syncCollectionToPostman()
    } catch (err) {
      throw new Error(`Loading ${localPostman} failed.`)
    }
  }

  async before(): Promise<void> {
    const {
      consoleLine,
      options: {
        oaUrl,
        oaLocal,
        output,
        cliOptionsFile,
        collectionName,
        portmanConfigFile,
        portmanConfigPath,
        postmanConfigFile,
        filterFile,
        oaOutput,
        envFile,
        ignoreCircularRefs,
        includeTests,
        bundleContractTests,
        runNewman,
        newmanIterationData,
        syncPostman,
        jsonReport
      }
    } = this

    // --- Portman - Show processing output
    console.log(terminalColor.red(consoleLine))

    oaUrl && console.log(`${terminalColor.cyan(' Remote Url: ')} \t\t${terminalColor.green(oaUrl)}`)
    oaLocal &&
      console.log(`${terminalColor.cyan(' Local Path: ')} \t\t${terminalColor.green(oaLocal)}`)
    output &&
      console.log(`${terminalColor.cyan(' Output Path: ')} \t\t${terminalColor.green(output)}`)
    oaOutput &&
      console.log(
        `${terminalColor.cyan(' OpenAPI Output Path: ')} \t${terminalColor.green(oaOutput)}`
      )

    cliOptionsFile &&
      console.log(
        `${terminalColor.cyan(' Portman CLI Config: ')} \t${terminalColor.green(cliOptionsFile)}`
      )
    console.log(
      `${terminalColor.cyan(' Portman Config: ')} \t${terminalColor.green(portmanConfigFile ? portmanConfigFile : 'portman-config.default.json')}`
    )
    console.log(
      `${terminalColor.cyan(' Postman Config: ')} \t${terminalColor.green(postmanConfigFile ? postmanConfigFile : 'postman-config.default.json')}`
    )

    filterFile &&
      console.log(`${terminalColor.cyan(' Filter Config: ')} \t${terminalColor.green(filterFile)}`)

    console.log(`${terminalColor.cyan(' Environment: ')} \t\t${terminalColor.green(envFile)}`)
    console.log(`${terminalColor.cyan(' Inject Tests: ')} \t${terminalColor.green(includeTests)}`)
    bundleContractTests &&
      console.log(
        `${terminalColor.cyan(' Bundle Tests: ')} \t${terminalColor.green(bundleContractTests)}`
      )
    console.log(`${terminalColor.cyan(' Run Newman: ')} \t\t${terminalColor.green(!!runNewman)}`)
    runNewman &&
      jsonReport &&
      console.log(`${terminalColor.cyan(' JSON Report: ')} \t\t${terminalColor.green(jsonReport)}`)
    console.log(
      `${terminalColor.cyan(' Newman Iteration Data: ')}${terminalColor.green(newmanIterationData ? newmanIterationData : false)}`
    )
    console.log(
      `${terminalColor.cyan(' Upload to Postman: ')} \t${terminalColor.green(syncPostman)}  `
    )

    collectionName &&
      console.log(
        `${terminalColor.cyan(' OpenAPI title: ')} \t${terminalColor.green(collectionName)}`
      )

    console.log(terminalColor.red(consoleLine))

    if (ignoreCircularRefs) {
      console.log(
        '🙈',
        terminalColor.red(
          'Ignoring circular references in OpenAPI Spec. Recursive schemas use embedded definitions for validation.'
        ),
        '🙈'
      )
      console.log(terminalColor.red(consoleLine))
    }
    await this.ensurePortmanTmpRoot()

    const configData = await getConfig(portmanConfigPath)

    if (Either.isLeft(configData)) {
      return PortmanError.render(configData.left)
    }

    const config = validate(configData.right as PortmanConfig)

    if (Either.isLeft(config)) {
      console.log(
        `${terminalColor.red(' Invalid Portman Config: ')} \t\t${terminalColor.green(portmanConfigPath)}`
      )
      console.log(config.left)
      console.log(terminalColor.red(consoleLine))
      process.exit(1)
    } else {
      this.config = config.right
    }
  }

  async after(): Promise<void> {
    const { consoleLine, collectionFile } = this

    if (this.portmanTmpRoot) await clearTmpDirectory(path.join(this.portmanTmpRoot, 'working'))
    console.log(terminalColor.green(consoleLine))

    console.log(
      '🚀',
      `${terminalColor.cyan('Collection written to:')} ${terminalColor.green(collectionFile)}`,
      '🚀'
    )

    console.log(terminalColor.green(consoleLine))

    // Display warning
    this.displayMissingTargets(this.testSuite.track)
  }

  async parseOpenApiSpec(): Promise<void> {
    // --- OpenApi - Get OpenApi file locally or remote
    const { oaLocal, oaUrl, filterFile, oaOutput, ignoreCircularRefs, collectionName } =
      this.options
    const oasFormatter = new OpenApiFormatter()

    let openApiSpec: string | undefined

    if (oaUrl) {
      try {
        const openApiObj = await oasFormatter.parseFile(oaUrl as string)
        const fileName = oaUrl.replace(/\/$/, '').split('?')[0].split('/').pop()
        openApiSpec = path.join(this.portmanTmpRoot, fileName as string)
        await oasFormatter.writeFile(openApiSpec, openApiObj, { format: 'yaml' })
      } catch (err) {
        console.error('\x1b[31m', `OAS URL error - There is a problem with the url: "${oaUrl}"`)
        console.error('\x1b[31m', err)
        process.exit(1)
      }
    }

    if (oaLocal) {
      const oaLocalPath = path.resolve(oaLocal)
      if (fs.existsSync(oaLocalPath)) {
        openApiSpec = oaLocalPath
      } else {
        console.error('\x1b[31m', 'Local OAS error - no such file or directory "' + oaLocal + '"')
      }
    }

    if (!openApiSpec) {
      throw new Error(`Error initializing OpenApi Spec.`)
    }

    const specExists = await fs.pathExists(openApiSpec)

    if (!specExists) {
      throw new Error(`${openApiSpec} doesn't exist. `)
    }

    if (filterFile) {
      try {
        const openApiSpecPath =
          oaOutput || path.join(this.portmanTmpRoot, 'converted', 'filtered.yml')

        // Create oaOutput file if it doesn't exist
        fs.outputFileSync(openApiSpecPath, '', 'utf8')

        await oasFormatter.filter({
          inputFile: openApiSpec,
          filterFile: filterFile,
          outputFile: openApiSpecPath
        })
        openApiSpec = openApiSpecPath
      } catch (err) {
        throw new Error(`Filter file error - ${filterFile} doesn't exist. `)
      }
    }

    const oasParser = new OpenApiParser()
    try {
      await oasParser.convert({
        inputFile: openApiSpec,
        ignoreCircularRefs
      })
    } catch (err) {
      const message = err.toString()
      const circularRef = message.includes('Circular $ref')
      console.error(
        '\x1b[31m',
        `OAS File Error - There is an issue with the OpenAPI file, preventing it from being parsed properly.`
      )
      console.error('\x1b[31m', message)
      if (circularRef) {
        const docLink = 'https://github.com/apideck-libraries/portman/tree/main/docs/ERRORS.md'
        console.error('\x1b[31m', `\nPlease see ${docLink} for more information about this error.`)
      }
      console.error('\x1b[31m', this.consoleLine)
      process.exit(1)
    }

    // Assign oasParser entity
    this.oasParser = oasParser

    // Rename OpenAPI document title
    if (collectionName) {
      this.oasParser.oas = renamePostmanCollection(this.oasParser.oas, this.options)
    }
  }

  async convertToPostmanCollection(): Promise<void> {
    // --- openapi-to-postman - Transform OpenApi to Postman collection
    const { postmanConfigPath, localPostman } = this.options
    const oaToPostman = new OpenApiToPostmanService()

    // Clone oasParser to prevent altering with added minItems, maxItems and JSON schema
    const oasCopy = _.cloneDeep(this.oasParser.oas)

    const oaToPostmanConfig: IOpenApiToPostmanConfig = {
      openApiObj: oasCopy,
      outputFile: path.join(this.portmanTmpRoot, 'working', 'tmpCollection.json'),
      configFile: postmanConfigPath as string
    }

    let postmanObj: Record<string, unknown>

    if (localPostman) {
      try {
        const postmanJson = path.resolve(localPostman)
        postmanObj = JSON.parse(fs.readFileSync(postmanJson, 'utf8').toString())
      } catch (err) {
        throw new Error(`Loading ${localPostman} failed.`)
      }
    } else {
      postmanObj = await oaToPostman.convert(oaToPostmanConfig).catch(err => {
        console.error('Postman Collection generation failed: ', err.toString())
        process.exit(1)
      })
    }

    await this.runPortmanOverrides(postmanObj)

    this.postmanParser = new PostmanParser({
      collection: this.postmanCollection,
      oasParser: this.oasParser
    })

    this.portmanCollection = this.postmanParser.collection.toJSON()
  }

  injectTestSuite(): void {
    const { config, options, oasParser, postmanParser } = this

    const testSuite = new TestSuite({ oasParser, postmanParser, config, options })

    if (options?.includeTests) {
      // Inject automated tests
      testSuite.generateContractTests()

      // Inject content tests
      testSuite.injectContentTests()
    }

    // Inject variable assignment
    testSuite.injectAssignVariables()

    // Inject postman extended tests
    testSuite.injectExtendedTests()

    // Inject overwrites
    testSuite.injectOverwrites()

    // Inject PreRequestScripts
    testSuite.injectPreRequestScripts()

    this.testSuite = testSuite
    this.portmanCollection = testSuite.collection.toJSON()
  }

  injectVariationTests(): void {
    const {
      options: { includeTests },
      testSuite
    } = this

    if (
      includeTests &&
      testSuite &&
      testSuite?.variationTests?.length &&
      testSuite?.variationTests?.length > 0
    ) {
      // Inject variations
      this.variationWriter = new VariationWriter({
        testSuite: testSuite,
        variationFolderName: 'Variation Tests'
      })
      testSuite.variationWriter = this.variationWriter
      testSuite.generateVariationTests()

      this.portmanCollection = testSuite.collection.toJSON()
    }
  }

  // eslint-disable-next-line @typescript-eslint/ban-types
  async runPortmanOverrides(postmanCollection: CollectionDefinition): Promise<void> {
    // --- Portman - Overwrite Postman variables & values
    const { config, options } = this
    const collectionWriter = new CollectionWriter(config, options, postmanCollection)
    collectionWriter.execute()

    this.postmanCollection = new Collection(collectionWriter.collection)
  }

  injectIntegrationTests(): void {
    const {
      options: { includeTests },
      testSuite
    } = this

    if (includeTests && testSuite) {
      // Inject variations
      this.integrationTestWriter = new IntegrationTestWriter({
        testSuite: testSuite,
        integrationTestFolderName: 'Integration Tests'
      })

      testSuite.integrationTestWriter = this.integrationTestWriter
      testSuite.generateIntegrationTests()

      this.portmanCollection = testSuite.collection.toJSON()
    }
  }

  injectVariationOverwrites(): void {
    const { testSuite, variationWriter } = this
    if (!variationWriter || !testSuite) return

    this.postmanParser.map(this.portmanCollection)
    Object.entries(variationWriter.overwriteMap).map(([id, overwrites]) => {
      const pmOperation = this.postmanParser.getOperationByItemId(id)
      pmOperation && testSuite.injectOverwrites([pmOperation], overwrites)
    })

    this.portmanCollection = this.postmanParser.collection.toJSON()
  }

  moveContractTestsToFolder(): void {
    if (!this.options.bundleContractTests) return

    let pmOpsWithContractTest: (string | undefined)[] = []

    // map back over settings and get all operation ids that have contract tests
    pmOpsWithContractTest = this.testSuite.requestTestTypes
      .filter(obj => obj.reqTestType === PortmanTestTypes.contract)
      .map(obj => obj.postmanItemId)

    if (!pmOpsWithContractTest) return

    // Create contract test folder
    const contractTestFolder = new ItemGroup({
      name: `Contract Tests`
    }) as ItemGroup<Item>

    pmOpsWithContractTest.map(id => {
      const pmOperation = this.postmanParser.getOperationByItemId(id)
      let target: ItemGroup<Item>

      if (pmOperation) {
        // get the folder this operation is in
        const parent = pmOperation.getParent()

        if (parent) {
          // remove the operation from the folder
          parent?.items.remove(item => item.id === id, {})

          // If we just removed the last item, remove the folder
          if (parent?.items.count() === 0) {
            this.postmanParser.collection.items.remove(item => item.id === parent.id, {})
          }

          if (!Collection.isCollection(parent)) {
            // check if we've already recreated operations folder in Contract Test folder
            const folderName = parent.name
            const folder: unknown = contractTestFolder.oneDeep(folderName)

            if (folder) {
              target = folder as ItemGroup<Item>
            } else {
              // recreate the operations original folder to move operation to
              const newFolder = new ItemGroup({
                name: folderName
              }) as ItemGroup<Item>
              contractTestFolder.items.add(newFolder)
              target = newFolder
            }
          } else {
            target = contractTestFolder
          }
          target.items.add(pmOperation.item)
        }
      }
    })

    // Add contract test folder to root of collection
    this.postmanParser.collection.items.prepend(contractTestFolder)
    this.portmanCollection = this.postmanParser.collection.toJSON()
  }

  writePortmanCollectionToFile(): void {
    // --- Portman - Write Postman collection to file
    const { output } = this.options
    const { globals } = this.config
    const fileName = this?.portmanCollection?.info?.name || 'portman-collection'

    let postmanCollectionFile: string
    if (output) {
      postmanCollectionFile = output as string
      if (!postmanCollectionFile.includes('.json')) {
        console.error(
          '\x1b[31m',
          'Output file error - Only .json filenames are allowed for "' + postmanCollectionFile + '"'
        )
        process.exit(1)
      }
    } else {
      this.portmanTmpRoot ||= createPortmanTmpRootSync()
      postmanCollectionFile = path.join(
        this.portmanTmpRoot,
        'converted',
        `${changeCase(fileName, 'camelCase')}.json`
      )
    }

    try {
      // --- Portman - Set Postman Version from OpenAPI version
      if (this.oasParser?.oas?.info?.version && this.postmanParser?.collection) {
        const postmanVersion = new Version(this.oasParser.oas.info.version)

        if (
          postmanVersion.major !== undefined &&
          postmanVersion.minor !== undefined &&
          postmanVersion.patch !== undefined
        ) {
          // Set the version object
          this.postmanParser.collection.version = postmanVersion
        }
      }

      // Set portman collection
      this.portmanCollection = this.postmanParser.collection.toJSON()

      // --- Portman - Strip Response Examples
      if (globals?.stripResponseExamples) {
        this.portmanCollection = stripResponseExamples(this.portmanCollection)
      }

      let collectionString = JSON.stringify(this.portmanCollection, null, 2)

      // --- Portman - Replace & clean-up Portman
      if (globals?.portmanReplacements) {
        collectionString = writeRawReplacements(collectionString, globals.portmanReplacements)
        this.portmanCollection = new Collection(JSON.parse(collectionString)).toJSON()
      }

      fs.outputFileSync(postmanCollectionFile, collectionString, 'utf8')
      this.collectionFile = postmanCollectionFile
    } catch (err) {
      console.error(
        '\x1b[31m',
        'Output file error - no such file or directory "' + postmanCollectionFile + '"'
      )
      process.exit(1)
    }
  }

  async checkTlsSuite(document?: OpenApiDocument): Promise<void> {
    // --- Portman - Post-quantum TLS check of the base URL
    if (!this.options.checkTls) return
    const { consoleLine } = this
    const target = resolveTlsTarget(this.options.baseUrl, document ?? this.oasParser?.oas)
    const result: TlsCheckResult =
      'skipped' in target ? { status: 'skipped', reason: target.skipped } : await checkTls(target)

    const color =
      result.status === 'ready'
        ? terminalColor.green
        : result.status === 'unknown' || result.status === 'skipped'
          ? terminalColor.yellow
          : terminalColor.red
    console.log(terminalColor.green(consoleLine))
    console.log(`${terminalColor.cyan(' Post-quantum TLS: ')} ${color(formatTlsResult(result))}`)
    console.log(terminalColor.green(consoleLine))
  }

  async runNewmanSuite(): Promise<void> {
    if (this.options.runNewman) {
      warnNewmanExternal()
      if (this.options.jsonReport) console.warn('Portman warning: jsonReport was not written.')
      throw new Error(
        'Newman execution was skipped. Run the exported collection with Newman separately.'
      )
    }
  }

  async syncCollectionToPostman(): Promise<void> {
    // --- Portman - Upload Postman collection to Postman app
    const {
      portmanCollection,
      options: { syncPostman, postmanRefreshCache, postmanFastSync, syncPostmanCollectionIds }
    } = this

    if (!syncPostman) return

    const postmanUid = this.options?.postmanUid
      ? this.options.postmanUid
      : process.env.POSTMAN_COLLECTION_UID || ''
    const postmanWorkspaceName = this.options?.postmanWorkspaceName
      ? this.options.postmanWorkspaceName
      : process.env.POSTMAN_WORKSPACE_NAME || ''
    let postmanRefreshCacheValue = postmanRefreshCache

    const consoleLine = process.stdout.columns ? '='.repeat(process.stdout.columns) : '='.repeat(80)

    // When specific postmanUid is set, refresh the cache always
    if (postmanUid !== '') {
      postmanRefreshCacheValue = true
    }

    this.postmanSyncService = new PostmanSyncService({
      postmanUid,
      postmanWorkspaceName,
      portmanCollection,
      postmanRefreshCache: postmanRefreshCacheValue,
      postmanFastSync: postmanFastSync,
      syncPostmanCollectionIds
    })

    let response: unknown

    try {
      response = await this.postmanSyncService.sync()
    } catch (error) {
      console.log(`\n`)
      console.log(terminalColor.red(consoleLine))
      console.log(terminalColor.red('Postman sync failed with: '))
      console.log('😰', terminalColor.yellow(error?.message || error))

      console.log(terminalColor.red(consoleLine))
      process.exit(1)
    }

    // Process Postman API response as console output
    const { status, data } = JSON.parse(response as string)

    if (status === 'success') {
      this.postmanSyncService?.postmanWorkspaceName &&
        console.log(
          `${terminalColor.cyan('   -> Postman Workspace: ')}${terminalColor.green(this.postmanSyncService?.postmanWorkspaceName)}`
        )
      console.log(
        `${terminalColor.cyan('   -> Postman Name: ')} \t ${terminalColor.green(data?.collection?.name || this.postmanSyncService?.collectionName)}`
      )
      console.log(
        `${terminalColor.cyan('   -> Postman UID: ')} \t ${terminalColor.green(data?.collection?.uid || this.postmanSyncService.postmanUid)}`
      )
    }

    if (status === 'fail') {
      console.log(
        `${terminalColor.red('   -> Postman Name: ')} \t${portmanCollection?.info?.name || this.postmanSyncService?.collectionName}`
      )
      console.log(
        `${terminalColor.red('   -> Postman UID: ')} \t${data?.collection?.uid || this.postmanSyncService.postmanUid}`
      )

      console.log(data?.error)
      console.log(`\n`)
      console.log(terminalColor.red(consoleLine))
      process.exit(1)
    }
  }

  displayMissingTargets = (track: Track): void => {
    const {
      consoleLine,
      options: { warn }
    } = this

    if (warn === false) {
      return
    }

    // Deduplicate missing targets
    const uniqueOperationIds = Array.from(new Set(track.openApiOperationIds))
    const uniqueOperations = Array.from(new Set(track.openApiOperations))

    if (uniqueOperationIds.length > 0 || uniqueOperations.length > 0) {
      console.log(
        terminalColor.yellow(
          'WARNING: The following targets are missing from the OpenAPI specification.'
        )
      )
      if (uniqueOperationIds.length > 0) {
        const idsList = uniqueOperationIds.join(', ')
        console.log(terminalColor.yellow(`operationId:\t\t${idsList}`))
      }
      if (uniqueOperations.length > 0) {
        const opsList = uniqueOperations.join(', ')
        console.log(terminalColor.yellow(`openApiOperation:\t${opsList}`))
      }
      console.log(terminalColor.yellow(consoleLine))
    }
  }
}
