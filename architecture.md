# Portman architecture

Portman converts API contracts into requests, enriches those requests with tests and variables, and exports or executes the result. The OpenCollection pipeline keeps request definitions, Portman test intent, and runtime-specific output separate.

## Flow

```mermaid
flowchart TD
  File["OpenAPI file or URL"] --> Loader["OpenAPI loader<br/>reference resolution"]
  Loader --> API["OpenAPI document"]
  API --> Converter["Input converter<br/>BrunoOpenApiConverter"]
  Converter --> Base["Base OpenCollection"]
  Direct["OpenCollection input"] --> Validate["Validate input"]
  Validate --> Base
  Base --> Enrich["Portman enrichment"]
  Config["Portman configuration"] --> Enrich
  API -. "Contract and operation references" .-> Enrich
  Enrich --> Model["PortmanCollection<br/>requests, assertions, assignments and scripts"]
  Model --> Postman["Postman plugin"]
  Model --> OpenCollection["OpenCollection plugin"]
  Model --> Bruno["Bruno plugin"]
  Model --> Http[".http plugin"]
  Postman --> PostmanFile["Postman JSON"]
  OpenCollection --> OpenCollectionFile["OpenCollection YAML or directory"]
  Bruno --> BrunoFiles["Bruno files"]
  Http --> HttpFile[".http file"]
  Model --> Native["Native HTTP runner"]
  Native --> NativeReport["CLI summary and optional JSON report"]
  PostmanFile -. "Optional publishing" .-> Sync["Postman sync"]
  PostmanFile -. "Run separately" .-> Newman["Newman"]
  BrunoFiles -. "Run separately" .-> BrunoCLI["Bruno CLI"]
```

The diagram shows the default OpenCollection pipeline. Select `--pipeline v1` to generate and modify Postman collections directly with the v1 OpenAPI to Postman converter. Postman remains the default export format.

## Code layout

The OpenCollection pipeline lives under `src/pipeline`.

```text
src/pipeline/
  input/       OpenAPI conversion, request details and example generation
  core/        Portman models, enrichment and identities
  utils/       Shared pipeline helpers
  generators/  Postman, OpenCollection, Bruno and .http output plugins
  execution/   Native HTTP runner, assertions and CLI reporting
  tests/       Pipeline, parity and regression tests
  pipeline.ts  Stage orchestration and plugin registration
  index.ts     Public pipeline exports
```

Each output format has its own directory.

```text
generators/
  postman/        Postman collection generation, requests and authentication
  opencollection/ OpenCollection generation and file writing
  bruno/          Bruno collection generation and file writing
  http/           Portable .http generation
  shared/         Assertion rendering, compatibility reports and replacements
```

The generator layer renders the core model for each output format. The execution layer can also run the model directly. The root pipeline entry point continues to export the public interfaces and classes.

## Inputs and conversion

The [OpenAPI loader](src/pipeline/input/loadOpenApi.ts) reads JSON or YAML from a file or URL and resolves references. It handles circular references according to `ignoreCircularRefs` and resolves relative server URLs for remote descriptions. The CLI uses this loader for the OpenCollection pipeline. The legacy pipeline continues to use Swagger Parser.

When circular references are retained, the [response schema check](src/pipeline/core/checks/contract/checkResponseJsonSchema.ts) embeds resolvable references as JSON Schema definitions. This keeps exported checks self-contained. Unresolved references still cause the schema check to be skipped.

OpenAPI supplies the contract, including operations, schemas, authentication and servers. `BrunoOpenApiConverter` uses Bruno's converters to create an OpenCollection request model, then restores or normalizes details needed by Portman. Bruno can resolve local component references in a supplied document. Portman loads external files and resolves references before calling Bruno. Library callers can use `loadOpenApiFile` or pass an already loaded document to `loadOpenApi`.

The loader accepts OpenAPI 3.2 documents with standard methods, QUERY and `additionalOperations`. The converter preserves the declared method and operation reference. Bruno CLI uppercases method names, so strict Bruno export rejects custom methods with nonuppercase spelling. Querystring parameters and streaming item schemas remain unsupported. The loader also rejects `$self` because its reference base semantics are not implemented. Loading is not full OpenAPI specification validation.

An explicit `globals.collectionVariables.baseUrl` overrides the generated document
server default, including its generated environment value. Explicit path and
operation servers remain request scoped and can still target other hosts.

An existing OpenCollection can also be loaded directly. It is validated against the OpenCollection schema. Optional source references associate its requests with OpenAPI operations. Contract, variation and integration tests require an OpenAPI document. Requests without source references can still be enriched where the configuration does not require the contract.

See [the input converter](src/pipeline/input/openapi.ts), [the model](src/pipeline/core/model.ts) and [the pipeline](src/pipeline/pipeline.ts).

## Internal model and enrichment

`PortmanCollection` contains a base OpenCollection, metadata and operations keyed by request identity. Each operation can hold a source reference, structured assertions, variable assignments and runtime-specific scripts. Multiple requests can reference the same OpenAPI operation, for example when Portman creates a variation.

Enrichment applies configuration to a copy of the base collection. It can overwrite request values, add contract and content checks, generate variations and integration requests, and define variable assignments. Keeping assertions as structured data lets each output plugin choose how to represent them. Repeated enrichment starts from the base collection.

The [enrichment coordinator](src/pipeline/core/enrich.ts) preserves the order of these stages. Feature implementations live under `src/pipeline/core/`.

```text
overwrites/     Request headers, query and path parameters, base URL, body and security
checks/         Contract and content assertions, with individual contract checks
variables/      Variable assignments from request, response, header and fixed values
variations/     Variation generation and expansion
integrations/   Integration flow generation
globals/        Collection settings, replacements and ordering
```

For example, [overwriteRequestBaseUrl](src/pipeline/core/overwrites/overwriteRequestBaseUrl.ts) handles base URL changes, and [applyOverwrites](src/pipeline/core/overwrites/applyOverwrites.ts) coordinates the individual request updates.

See [the enrichment engine](src/pipeline/core/enrich.ts) and [the assertion renderer](src/pipeline/generators/shared/render.ts).

## Export and compatibility

Output plugins consume the enriched model and return data plus a conversion report. The Postman and Bruno adapters render checks for their respective runtimes. OpenCollection can be written as a bundled file or a directory. Portable `.http` files describe requests and cannot execute Portman checks or variable assignments.

Strict compatibility is the default. Unsupported assertions produce errors unless `--compatibility warn` is selected, in which case omitted assertions are recorded in the conversion report. Other unsupported capabilities can still be errors. Custom scripts may be runtime-specific and are reported accordingly.

See [the Postman plugin](src/pipeline/generators/postman/plugin.ts), [the OpenCollection plugin](src/pipeline/generators/opencollection/plugin.ts), [the Bruno plugin](src/pipeline/generators/bruno/plugin.ts) and [the HTTP plugin](src/pipeline/generators/http/plugin.ts). Each format includes colocated tests.

## Execution and reporting

The native runner executes the enriched model directly using HTTP requests. It evaluates supported structured assertions and carries assigned variables into subsequent requests. It reports each request and check during the run, then prints a summary. `--portmanReport <path>` writes the native report to JSON. Failed requests or checks make the CLI exit with a nonzero status after the run. When a request fails before a response is available, its checks are recorded as not run in the CLI and JSON report. They remain in the assertion total and are excluded from passed and failed counts.

The native runner rejects unsupported runtime scripts, authentication and request settings. An HTTP status alone does not fail a request unless an assertion checks it. Newman is no longer bundled. Export a Postman collection and run Newman separately. Bruno execution also happens outside Portman. Postman synchronization is an optional publishing step.

The runner uses a [scoped variable store](src/pipeline/execution/scopedVariables.ts) for one execution. Resolution, from highest to lowest priority, is runtime, explicit run overrides, request, nearest folder, environment and collection. Portman scripts and generated assignments write to runtime scope. Request values expire after the request, folder values belong to their folder, and environment and collection writes remain in memory for the run. Script unsets mask lower scopes. JSON values retain their types until request interpolation requires text.

OpenCollection `set-variable` actions run in collection, folder and request order. The native runner supports the [selector subset](src/pipeline/execution/variableActions.ts) consisting of `req.url`, `req.method`, `req.headers`, `req.body` before a request and `res.status`, `res.headers`, `res.body`, `res.text`, `res.elapsedMs` after a response. Body and header selectors may use property names and numeric indexes, such as `res.body.data[0].id` or `res.headers["X-Token"]`. Header lookup is case insensitive. An omitted phase defaults to `after-response`. Unsupported expressions fail the request with a clear error. Missing values and disabled actions are skipped. Before-request actions precede Portman scripts. After-response actions run after assertions and Portman assignments.

OpenCollection export can represent response body and header assignments as actions when assignment logging is disabled. Portman keeps generated scripts when logging is enabled, an assertion references the assigned variable, other scripts are present, or an assignment cannot be mapped. Postman and Bruno exports retain their existing generated scripts. The internal `VariableAssignment` model remains unchanged.

See [the native runner](src/pipeline/execution/nativeRunner.ts), [the native assertions](src/pipeline/execution/nativeAssertions.ts) and [the CLI reporter](src/pipeline/execution/nativeReporter.ts).

## Library entry points

```typescript
const portman = new Portman()
portman.loadOpenApi(document)
portman.convert()
portman.enrich(config)

const openApi = portman.getOpenApi()
const openCollection = portman.getOpenCollection()
const enriched = portman.getPortmanCollection()
const { data, report } = portman.export({ format: 'postman' })
const runReport = await portman.execute()
```

Use `loadOpenCollection(collection, sources?, document?)` for direct input. The getters return copies. Register another output plugin with `registerOutputPlugin` when a new format is needed.

See [the Portman facade](src/Portman.ts) and [the CLI entry point](src/index.ts) for orchestration. The [migration verification notes](docs/opencollection-parity.md) describe parity tests and intentional differences.
