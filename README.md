[![Portman: contract testing for OpenAPI](https://raw.githubusercontent.com/apideck-libraries/portman/main/docs/img/portman-banner.png)](https://www.getportman.com)

<p align="center">
  <a href="https://www.npmjs.com/package/@apideck/portman"><img src="https://img.shields.io/npm/v/@apideck/portman.svg" alt="Total Downloads"></a>
  <a href="https://www.npmjs.com/package/@apideck/portman"><img src="https://img.shields.io/npm/dw/@apideck/portman.svg" alt="Latest Stable Version"></a>
  <a href="https://www.npmjs.com/package/@apideck/portman"><img src="https://img.shields.io/npm/dt/@apideck/portman.svg" alt="Total Downloads"></a>
</p>

# Portman 👨🏽‍🚀

Generate API requests and contract, variation and integration tests from OpenAPI. Enrich requests with variables and overrides, then export or run them with Portman.

Portman leverages OpenAPI documents, with all its defined API request/response properties, to generate Postman, Bruno and .HTTP requests. Let Portman do all the work and inject contract & variation tests with a minimum of configuration. Customize the requests & variables with a wide range of options to assign & overwrite variables.

## What's new in v2

- The OpenCollection pipeline is the default. Postman remains the default output.
- Export Postman, Bruno, OpenCollection or portable HTTP requests.
- Run requests and checks with the native Portman runner and write a JSON report.
- Basic OpenAPI 3.2 support includes `QUERY` and `additionalOperations`. See [the limitations](#openapi-32-support).
- The [architecture guide](architecture.md) explains the conversion, enrichment and export stages.

## Why use Portman?

Convert your OpenAPI spec, generate contract and variation tests, and run them with Portman or an external runtime.
Include the Portman CLI as part of an automated process for injecting the power of Portman directly into your CI/CD pipeline.

[Read the full blog post](https://blog.apideck.com/announcing-portman)

## Features

With Portman, you can:

- [x] Convert an OpenAPI document to a Postman collection
  - [x] Support for OpenAPI 3.0
  - [x] Support for OpenAPI 3.1
  - [x] Basic OpenAPI 3.2 support, including `QUERY` and `additionalOperations` in the OpenCollection pipeline [learn more](#openapi-32-support)
- [x] Export Bruno collections and Bruno JSON [learn more](#bruno-export)
- [x] Export OpenCollection bundles and directories [learn more](#opencollection-export)
- [x] Export portable HTTP requests with compatibility reporting [learn more](#http-export)
- [x] Run requests and checks with the native Portman runner and write JSON reports [learn more](#native-execution-and-reporting)
- Extend the Postman collection with capabilities
  - [x] Inject Postman Contract Tests - [learn more](./examples/testsuite-contract-tests/readme.md)
  - [x] Assign collection variables - [learn more](./examples/testsuite-assign-variables/readme.md)
  - [x] Inject Postman Variation Tests - [learn more](./examples/testsuite-variation-tests/readme.md)
  - [x] Inject Postman Integration Tests
  - [x] Inject Postman with Pre-request & Tests scripts on a collection or operation level - [learn more](./examples/testsuite-pre-request-scripts/readme.md)
  - [x] Modify Postman requests - learn more [here](./examples/testsuite-overwrites/readme.md) and [here](./examples/testsuite-assign-overwrite/readme.md)
  - [x] Fuzz Postman requests - [learn more](./examples/testsuite-fuzzing-tests/readme.md)
  - [x] Security regression tests mapped to the OWASP API Top 10 - [learn more](./examples/testsuite-security-tests/readme.md)
- [x] Upload the Postman collection to your Postman app - [learn more](#configure-automatic-upload-to-postman-app)
- [x] Export Postman collections for external Newman execution - [learn more](#run-newman-externally)
- [x] Split the configuration into multiple files using $ref
- [x] Manage everything in config file for easy local or CI/CD usage - [learn more](#pass-all-cli-options-as-jsonyaml-file)

## Getting started

Run Portman against an existing OpenAPI specification using NPX.

```sh
npx @apideck/portman -l my-openapi-spec.yaml
```

For a hosted specification, use `-u` instead.

```sh
npx @apideck/portman -u https://petstore3.swagger.io/api/v3/openapi.json
```

Portman generates a Postman collection with a request for each operation and contract tests for the responses. See the [contract testing example](./examples/testsuite-contract-tests/readme.md) and its [configuration](./examples/testsuite-contract-tests/default-portman-config.json).

For OpenAPI filtering options, see the [OpenAPI Format documentation](https://github.com/thim81/openapi-format#openapi-filter-options).

## Installation

### NPX usage (recommended)

To execute the CLI without installing it via npm, use the npx method.

```shell
$ npx @apideck/portman -l your-openapi-file.yaml
```

### Local Installation

You can add the Portman CLI to the `node_modules` by using:

```shell
$ npm install --save @apideck/portman
```

or using yarn:

```shell
$ yarn add @apideck/portman
```

Note that this will require you to run the Portman CLI with `npx @apideck/portman -l your-openapi-file.yaml` or, if
you are using an older version of npm, `./node_modules/.bin/portman -l your-openapi-file.yaml`.

### Global Installation

```shell
$ npm install -g @apideck/portman
```

## CLI Usage

Usage `portman -u <url> | -l <path> [options]`. See the [CLI options](#cli-options) below.

### CLI Options

| Option | Description |
| --- | --- |
| `--url`, `-u <url>` | Load an OpenAPI document from a URL |
| `--local`, `-l <path>` | Load a local OpenAPI document |
| `--baseUrl`, `-b <url>` | Override the server URL |
| `--format` | `postman` (default), `opencollection`, `bruno`, `bruno-json`, `http` or `vitest` |
| `--output`, `-o <path>` | Set the output file or directory |
| `--layout` | OpenCollection layout, `bundled` (default) or `directory` |
| `--compatibility` | `strict` (default) or `warn` to allow omitted assertions where supported |
| `--conversionReport <path>` | Write the conversion report as JSON |
| `--runPortman` | Execute requests and checks with the native runner |
| `--portmanReport <path>` | Write the native run report as JSON. Requires `--runPortman` |
| `--portmanEnvironment <name>` | Select the environment for native execution |
| `--portmanTimeout <ms>` | Set the default native request timeout |
| `--portmanFollowRedirects` | Follow same-origin redirects in native runs |
| `--includeTests`, `-t <boolean>` | Include generated tests, enabled by default |
| `--bundleContractTests` | Group contract tests in a separate folder |
| `--portmanConfigFile`, `-c <path>` | Load Portman enrichment settings |
| `--postmanConfigFile`, `-s <path>` | Load converter settings |
| `--cliOptionsFile <path>` | Load CLI options from JSON or YAML |
| `--filterFile <path>`, `--oaOutput <path>` | Filter OpenAPI or write the filtered document |
| `--envFile <path>` | Load environment variables |
| `--collectionName <name>` | Override the collection name |
| `--extraUnknownFormats` | Allow additional formats in schema validation |
| `--ignoreCircularRefs` | Keep circular references during loading |
| `--logAssignVariables <boolean>` | Toggle variable assignment logging |
| `--warn` | Toggle warnings for missing operation IDs |
| `--checkTls` | Check the server for post-quantum TLS key exchange |
| `--syncPostman` | Upload the Postman collection |
| `--postmanUid`, `-p <uid>` | Select the Postman collection to update |
| `--postmanWorkspaceName <name>` | Select the Postman workspace |
| `--postmanFastSync`, `--postmanRefreshCache` | Recreate the collection during sync or refresh the sync cache |
| `--init` | Initialize configuration in an interactive terminal |
| `--pipeline` | `opencollection` (default) or `v1` (OpenAPI to Postman) |
| `--help` | Show CLI help |
| `--version` | Show installed version |

###### Initialize Portman CLI configuration

```
portman --init
```

The `init` option will help you to configure the cliConfig options and put the default config, env file in place to kick-start the usage of Portman.

The `init` option is interactive and needs a terminal (TTY). In non-interactive environments (CI, scripts, AI agents) `portman --init` exits with code 1; configure Portman with `--cliOptionsFile` or CLI flags instead.

###### Pass in the remotely hosted spec

```
portman -u https://specs.apideck.com/crm.yml
```

###### Override the base URL and export a Postman collection

```
portman -u https://specs.apideck.com/crm.yml -b http://localhost:3050 -o collection.json
npx newman run collection.json --ignore-redirects
```

###### Pass the path to a local spec (useful when updating your specs) and output Postman collection locally

```
portman -l ./tmp/specs/crm.yml -o ./tmp/specs/crm.postman.json
```

###### Skip tests and just generate collection

```
portman -l ./tmp/specs/crm.yml -t false
```

###### Filter OpenAPI and generate collection

```
portman -u https://specs.apideck.com/crm.yml --filterFile examples/cli-filtering/oas-format-filter.json
```

For more details, review the [cli-filtering example](https://github.com/apideck-libraries/portman/tree/main/examples/cli-filtering).

###### Add extra forms to Json schema validation

```
portman -l ./tmp/specs/crm.yml -o ./tmp/specs/crm.postman.json --extraUnknownFormats ulid one two
```

This makes the schema validation more lenient, and solves problems with unknown formats

###### Upload newly generated collection to Postman, which will upsert the collection, based on the collection name

```
portman -l ./tmp/specs/crm.yml --syncPostman
```

Upload newly generated collection to Postman using the collection UID to overwrite the existing.

```
portman -l ./tmp/specs/crm.yml --syncPostman -p 9601963a-53ff-4aaa-92a0-2e70a8a2a748
```

When a collection gets large, the Postman API will compare all the requests when updating the collection. This can take some time even result in 5xx errors.
To overcome this, you can use the `--postmanFastSync` option. This option will sync your collection to Postman by using "delete" and "create" operations instead of the "update".

REMARK: Using `--postmanFastSync` will result in a new Postman collection and Postman UID for each sync.

```
portman -l ./tmp/specs/crm.yml --syncPostman --postmanFastSync
```

Portman caches a set of Postman API data to facilitate faster lookups and uploads, preventing unnecessary connecting to the Postman API.
In case you need to reset the cache you simply remove the `.portman/cache.json` file or set the `--postmanRefreshCache` option when running the Postman sync.

```
portman -l ./tmp/specs/crm.yml --syncPostman --postmanRefreshCache
```

###### Pass custom paths for config files

All configuration options to convert from OpenAPI to Postman can be on the [openapi-to-postman](https://github.com/postmanlabs/openapi-to-postman/blob/develop/OPTIONS.md) package documentation.
Portman provides a default openapi-to-postman configuration [postman-config.default.json](postman-config.default.json), which will be used if no custom config `--postmanConfigFile` is passed.

Portman configuration file in JSON format:

```
portman -u https://specs.apideck.com/crm.yml -c ./tmp/crm/portman-config.json -s ./common/postman-config.json
```

Portman configuration file in YAML format:

```
portman -u https://specs.apideck.com/crm.yml -c ./tmp/crm/portman-config.yaml -s ./common/postman-config.json
```

###### Pass all CLI options as JSON/YAML file

All the CLI options can be managed in a separate configuration file and passed along to the portman command. This will
make configuration easier, especially in CI/CD implementations.

Portman CLI options settings in JSON format

```
portman --cliOptionsFile ./examples/cli-options/portman-cli-options.json
```

Portman CLI options settings in YAML format

```
portman --cliOptionsFile ./examples/cli-options/portman-cli-options.yaml
```

All the available Portman CLI options can be used in the config file.
By passing the CLI options as parameter, you can overwrite the defined CLI options defined in the file.

For more details, review the [cli-options example](https://github.com/apideck-libraries/portman/tree/main/examples/cli-options).

###### Check the base URL for post-quantum TLS

Use `--checkTls` to test if the API server accepts post-quantum key exchange. Portman takes the `--baseUrl`, or else
the first `servers` URL of the spec (with the default values of its variables), and opens a TLS 1.3 handshake that
offers one hybrid group at a time: `X25519MLKEM768`, `SecP256r1MLKEM768` and `SecP384r1MLKEM1024`.

```
portman -l ./tmp/specs/crm.yml --checkTls
```

```
 Post-quantum TLS:  ready (api.example.com): TLSv1.3, X25519MLKEM768
 Post-quantum TLS:  not ready (api.example.com): TLS 1.3 with classical key exchange only (X25519). Turn on X25519MLKEM768
 Post-quantum TLS:  not ready (api.example.com): TLSv1.2 (prime256v1). Post-quantum key exchange needs TLS 1.3
```

Why: traffic that is sent today with classical key exchange can be recorded now and decrypted later, when an attack
becomes practical. In December 2026 the NSA advised organisations to move to post-quantum cryptography immediately
([CNN, 3 December 2026](https://edition.cnn.com/2026/12/03/business/encryption-threat-post-quantum-computing-intl)).

- The check is informational. It does not change the exit code.
- A timeout gives `unknown`, never `not ready`.
- The check needs a Node build with OpenSSL 3.5 or later (Node 22.20+ or 24.5+). An older build gives `unknown`.
- The check connects directly and does not use `HTTPS_PROXY`. On a network that allows outbound traffic only through a
  proxy, the result is probably `unknown`.
- It tests the key exchange of the host that the client reaches. Behind a CDN, that is the CDN, not the origin server.
  It does not test certificates or signatures.
- It skips `http` URLs, relative server URLs and base URLs that are Postman variables. Set `--baseUrl` for those.

### Output

Without an explicit output location, Portman writes the generated collection to a `converted` directory inside a unique system temporary directory, such as `<system-temp>/portman-<id>/converted/<collectionName>.json`. The CLI prints the output path. Use `--output` to keep the collection at a known location.

By using `-o` or `--output` parameter, you can define the location where the Postman collection will be written.

```
portman -l ./tmp/specs/crm.yml -o ./tmp/specs/crm.Postman.json
```

### Environment variables as Postman variables

Portman uses `dotenv` to not only access variables for functionality, but you can also add environment variables that you'd like declared within your Postman environment.
Simply prefix any variable name with `PORTMAN_`, and it will be available for use in your Postman collection as the camel-cased equivalent. For example:

```
PORTMAN_CONSUMER_ID=test_user_id
```

will be available in your collection or tests by referencing:

```
{{consumerId}}
```

It is possible to set a spec-specific `.env` file, that lives next to your config files. The path can be passed in via `envFile` cli option.
This is useful if you have Portman managing multiple specs that have unique environment requirements.

By default, Portman will leverage any ENVIRONMENT variable that is defined that starts with `PORTMAN_`.

Another option to set variables is by configuring them as `collectionVariables` in the [globals section](#portman---globals-property) of your Portman configuration.

## Portman Conversion pipeline

See the [architecture guide](architecture.md) for the conversion, enrichment, export and execution flow.

Portman stores assertions, assignments and source operation references in its own internal model, independently of the serialized OpenCollection specification.

Select `--pipeline v1` to use the Portman v1 converter powered by OpenAPI to Postman.

### Postman export

The CLI generates a Postman Collection v2.1 JSON file by default. The OpenCollection pipeline converts the OpenAPI operations into requests, then applies your Portman configuration to add contract checks, variations, variable assignments and request overwrites. Use `--format postman` to make the output format explicit.

```sh
portman -l api.yaml --format postman -c portman-config.json -o ./tmp/collection.json
```

Import the JSON file into Postman to inspect and run the requests. Collection variables and generated test scripts are included in the export. To run it in CI, follow the [Newman instructions](#run-newman-externally). Use `--syncPostman` to upload the collection to your Postman workspace, as described in [automatic upload](#configure-automatic-upload-to-postman-app).

Library callers can export the enriched collection with `portman.export({ format: 'postman' })`. The result contains the collection in `data` and compatibility issues in `report`. The CLI can save that report with `--conversionReport <path>`.

### Bruno export

Export requests to [Bruno](https://docs.usebruno.com/), an API client with a CLI for running collections.

```sh
portman -l api.yaml --format bruno -c portman-config.json -o ./tmp/bruno
```

See the [generated Bruno collection](examples/export-bruno/bruno/) and its [export example](examples/export-bruno/README.md).

The output directory must be empty or new. Run the generated collection with `bru run -r --env "Environment 1"` from that directory. The library's `export({ format: 'bruno' })` returns a `BrunoArtifact` containing a map of relative file paths to contents. Use `writeBrunoCollection` to write it to disk.

Bruno exports disable redirect following by default. An explicit request setting is preserved, including `followRedirects: true`. Embedded path values containing URL delimiters require encoding before running in Bruno. Portman reports a warning when it detects such values during export.

For a single Bruno JSON export, use `--format bruno-json --output ./tmp/bruno.json`. Import the file into Bruno. The library also supports `export({ format: 'bruno-json' })`.

### Vitest export

Generate a directory of native Vitest tests from the enriched collection.

```sh
portman -l api.yaml -c portman-config.json --format vitest -o ./tmp/api-vitest
npx vitest run ./tmp/api-vitest/collection.test.ts
```

The output directory must be new or empty. The generated test contains a `fetch`
call and individual Vitest assertions for each request. Assigned variables
carry between requests in the same file. Environment defaults live in
`utils/env.ts`. Set `PORTMAN_ENV` to select an environment or provide overrides
through `PORTMAN_VARIABLES` as a JSON object. Individual overrides use
`PORTMAN_<UPPER_SNAKE_CASE_NAME>`, such as `PORTMAN_BASE_URL`. JSON overrides
take precedence over prefixed variables and configured defaults.

Assigned variables can be referenced inside other variables. The exporter
supports `$randomInt`, `$randomBoolean`, `$randomUUID`, `$guid`, `$timestamp`
and `$isoTimestamp`. Other Postman dynamic variables are reported as
unsupported.

Install Vitest in the project running the tests. Schema checks additionally
require `ajv` and `ajv-formats`, for example with
`npm install -D vitest ajv ajv-formats`. Review generated files for credentials before
committing. Custom runtime scripts, custom assertion chains and unsupported
request settings are reported during export. Use
`--compatibility warn --conversionReport ./tmp/vitest-report.json` to allow
omissions and review the report.

See the [CRM example](examples/export-vitest/README.md).

### HTTP export

Export portable `.http` request files. The [HTTP Request in Editor specification](https://github.com/JetBrains/http-request-in-editor-spec/blob/master/spec.md) describes the format. Requests can be sent with the [JetBrains HTTP Client](https://www.jetbrains.com/help/idea/http-client-in-product-code-editor.html) or [REST Client for VS Code](https://github.com/Huachao/vscode-restclient).

```sh
portman -l api.yaml --format http -c portman-config.json -o ./tmp/requests.http
```

See the [generated `.http` file](examples/export-http/requests.http) and its [export example](examples/export-http/README.md).

The exporter omits checks and warns about each omission by default. Use `--conversionReport <path>` to save the details, or `--compatibility strict` to reject exports containing checks & assertions. Only the first environment is included. Unsupported authentication, bodies and variable assignments still cause errors.

### OpenCollection export

Export a bundled YAML file with the default layout.

```sh
portman -l api.yaml --format opencollection -c portman-config.json --layout bundled -o ./tmp/collection.yml
```

To write a directory with `opencollection.yml`, request files and environments, select the directory layout. Use a new or empty output directory.

```sh
portman -l api.yaml --format opencollection -c portman-config.json --layout directory -o ./tmp/opencollection
```

### Native execution and reporting

Use `portman -l api.yaml --runPortman --portmanReport ./tmp/native-report.json` to run the enriched requests with Portman. The CLI still writes the selected output format. Failed assertions or request errors produce a nonzero exit code after the report is written. Select an environment with `--portmanEnvironment` and set the default request timeout with `--portmanTimeout` in milliseconds. Native runs return redirect responses directly by default. Use `--portmanFollowRedirects` to follow same-origin redirects. Explicit request settings take precedence.

A native report contains the collection name, a summary and per-request results. For example, an abbreviated report might look like this.

```json
{
  "collection": "Example API",
  "summary": {
    "requests": 1,
    "passed": 1,
    "failed": 0,
    "assertions": 1,
    "failedAssertions": 0,
    "notRunAssertions": 0
  },
  "requests": [
    {
      "requestId": "getItems",
      "name": "Get items",
      "method": "GET",
      "outcome": "passed",
      "elapsedMs": 120,
      "status": 200,
      "assertions": [{ "name": "Status is 200", "passed": true }]
    }
  ]
}
```

The native runner supports HTTP requests, structured assertions, variable assignments, [native pre-request scripts](#native-portman-pre-request-scripts), basic, bearer and API key authentication, and JSON, text, XML and URL-encoded bodies. It rejects Postman and Bruno scripts, unsupported authentication and body types, and cross-origin redirects. HTTP status alone does not fail a request unless an assertion checks it. Checks blocked by a request error are reported as **Not run** and included in the assertion total.

### OpenAPI 3.2 support

The Portman conversion supports basic OpenAPI 3.2 conversion, including standard HTTP methods, `QUERY` and `additionalOperations`.

Querystring parameters, streaming `itemSchema` definitions and `$self` reference resolution are not supported and produce errors. Bruno export requires uppercase custom method names in strict mode because Bruno CLI uppercases methods. The loader requires a `paths` object to generate requests and does not perform full OpenAPI specification validation.

See the [Scalar Galaxy OpenAPI 3.2 example](examples/openapi-3.2/readme.md) for a runnable conversion using `QUERY` and a custom method.

The v1 pipeline does not support OpenAPI 3.2.

## Upgrading from v1

1. Run your existing configuration and compare it with `--pipeline v1` if needed.
2. Update authentication variables and review the [migration differences](#intentional-migration-differences).
3. Replace `--runNewman` with a separate [Newman run](#run-newman-externally), or use `--runPortman` for native execution.
4. Review the [breaking changes](CHANGELOG.md#breaking-changes) and use `--conversionReport report.json` to inspect compatibility issues.

```sh
portman -l api.yaml --format postman -o collection.json
portman -l api.yaml --runPortman --portmanReport report.json
```

## Portman settings

The Portman settings consist out of multiple parts:

- **version** : which refers to the JSON Portman configuration version.
- **tests** : which refers to the definitions for the generated contract & variance tests.
  - **contractTests** : refers to the options to enabled autogenerated contract tests.
  - **contentTests** : refers to the additional Postman tests that check the content.
  - **variationTests** : refers to the options to define variation tests.
  - **integrationTests** : refers to the options to define integration tests.
  - **extendTests** : refers to the custom additions of manually created Postman tests.
- **assignVariables** : which refers to setting Postman collection variables for easier automation.
- **overwrites** : which refers to the custom additions/modifications of the OpenAPI/Postman request data.
- **operationPreRequestScripts** : which refers to injecting Postman Pre-request Scripts for requests.
- **globals** : which refers to the customization that applies for the whole Postman collection.

### Portman targeting

It is possible to inject Postman tests and pre-register scripts, assign variables and overwrite query params, headers, request body data with values.

To be able to do this very specifically, there are options to define the targets:

- **openApiOperationId (String)** : References to the OpenAPI operationId, example: `leadsAll`
- **openApiOperationIds (Array)** : References to an array of OpenAPI operationIds, example: `['leadsAll', 'companiesAll', 'contactsAll']`
- **openApiOperation (String)** : References to a combination of the OpenAPI method & path, example: `GET::/crm/leads`

- **excludeForOperations (Array)** : References to OpenAPI operations that will be skipped for targeting. It supports both the `openApiOperationId` and `openApiOperation` format, example: `["leadsAdd", "GET::/crm/leads/{id}"]`

An `openApiOperationId` is an optional property. To offer support for OpenAPI documents that don't have operationIds, we
have added the `openApiOperation` definition, which is the unique combination of the OpenAPI method & path, with a `::`
separator symbol. The targeting option `excludeForOperations` is really useful when using wildcards, to allow exclusions from the wildcard.

This will allow targeting for very specific OpenAPI items.

To facilitate managing the filtering, we have included wildcard options for the `openApiOperation` option, supporting
the methods & path definitions.

REMARK: Be sure to put quotes around the target definition.

- **Strict matching** example: `"openApiOperation": "GET::/crm/leads",`
  This will target only the "GET" method and the specific path "/crm/leads"

- **Method wildcard matching** example: `"openApiOperation": "*::/crm/leads",`
  This will target all methods ('get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace') and the specific
  path "/crm/leads"

- **Path wildcard matching** example: `"openApiOperation": "GET::/crm/*"`
  This will target only the "GET" method and any path matching any folder behind the "/crm", like "/crm/companies" and
  "/crm/leads".

- **Method & Path wildcard matching** example: `"openApiOperation": "*::/crm/*",`
  A combination of wildcards for the method and path parts is even possible.

### Portman - `tests` properties

The Portman `tests` is where you would define the tests that would be applicable and automatically generated by Portman, based on the OpenAPI document.
The contract tests are grouped in an array of `contractTests`.

#### contractTests options

- **openApiOperationId (String)** : References to the OpenAPI operationId. (example: `leadsAll`)
- **openApiOperationIds (Array)** : References to an array of OpenAPI operationIds, example: `['leadsAll', 'companiesAll', 'contactsAll']`
- **openApiOperation (String)** : References to a combination of the OpenAPI method & path (example: `GET::/crm/leads`)
- **excludeForOperations (Array | optional)** : References to OpenAPI operations that will be skipped for targeting, example: `["leadsAdd", "GET::/crm/leads/{id}"]`
- **openApiRequest (String | optional)** : References to the OpenAPI request body content-type (supports wildcards like `application/*`) to use for the contract test. If not defined, the default request content-type from OpenAPI will be used, with a preference for `application/json`.
- **openApiResponse (String | optional)** : References to the OpenAPI response object code or `code::content-type` (supports wildcards like `text/*`) for which a contract test will be inserted. Examples: `"404"`, `"200::text/plain"`, `"200::text/*"`. If not defined, the 1st response object from OpenAPI will be taken as expected response.

  Contract tests are always attached to the main request that Portman generates for an operation. When your OpenAPI document lists multiple request or response content types, only one set will be used for that request. You can control which types are selected with the `openApiRequest` and `openApiResponse` options. To create individual requests for every content type, use the variation testing concept described below.

- **statusSuccess (Boolean)** : Adds the test if the response of the Postman request returned a 2xx
- **statusCode (Boolean, HTTP code)** : Adds the test if the response of the Postman request return a specific status code.
- **responseTime (Boolean)** : Adds the test to verify if the response of the Postman request is returned within a number of ms.
  - **maxMs (number)** : Define the expected number of ms for the `responseTime` check.
- **contentType (Boolean)** : Adds the test if the response header is matching the expected content-type defined in the OpenAPI spec.
- **jsonBody (Boolean)** : Adds the test if the response body is matching the expected content-type defined in the OpenAPI spec.
- **schemaValidation (Boolean)** : Adds the test if the response body is matching the JSON schema defined in the OpenAPI spec. The JSON schema is inserted inline in the Postman test.
  - **additionalProperties (Boolean)** : Extend the expected JSON schema used for the `schemaValidation` by setting all the `additionalProperties`. With `false`, every object schema that declares `properties` is closed, so undeclared response fields fail the check. Free-form objects, maps (`additionalProperties` set to a schema) and `allOf` members stay open.
- **headersPresent (Boolean)** : Adds the test to verify if the Postman response header has the required header names present, like defined in the OpenAPI spec.

For more details, review the [contract-tests example](https://github.com/apideck-libraries/portman/tree/main/examples/testsuite-contract-tests) and the [testsuite-contract-content-types example](https://github.com/apideck-libraries/portman/tree/main/examples/testsuite-contract-content-types) for some more details about targeting request body & response content-types.

#### variationTests options

- **openApiOperationId (String)** : References to the OpenAPI operationId for which a variation will be created. (example: `leadsAll`)
- **openApiOperationIds (Array)** : References to an array of OpenAPI operationIds, example: `['leadsAll', 'companiesAll', 'contactsAll']`
- **openApiOperation (String)** : References to a combination of the OpenAPI method & path for which a variation will be created. (example: `GET::/crm/leads`)
- **excludeForOperations (Array | optional)** : References to OpenAPI operations that will be skipped for targeting, example: `["leadsAdd", "GET::/crm/leads/{id}"]`
- **openApiResponse (String | optional)** : References to the OpenAPI response object code or `code::content-type`. Supports wildcards for both the code (e.g. `4*` or `*`) and the content type (e.g. `text/*` or `*`). Examples: `"404"`, `"200::text/plain"`, `"2*::application/json"`, `"2*::application/*"`, `"*::*"`. If not defined, the 1st response object from OpenAPI will be taken as expected response. If the configured response code is not defined in the OpenAPI document, Portman will not generate a variation for the targeted operations.
- **openApiRequest (String | optional)** : References to the OpenAPI request body content-type (supports wildcards like `application/*`) for which a variation will be created. If not defined, the default request content-type from OpenAPI will be used.

- **overwrites** : which refers to the custom additions/modifications of the OpenAPI/Postman request data, specifically for the variation.
- **fuzzing** : Fuzz testing sets unexpected values for API requests, to cause unexpected behavior and errors in the API response.
- **tests** : which refers to the definitions for the generated contract & variance tests for the variation.
  - **contractTests** : refers to the options to enabled autogenerated contract tests for the variation.
  - **contentTests** : refers to the additional Postman tests that check the content for the variation.
  - **extendTests** : refers to the custom additions of manual created Postman tests to be included in the variation.
- **assignVariables** : This refers to setting Postman collection variables that are assigned based on variation.

For more details, review the [content-variation example](https://github.com/apideck-libraries/portman/tree/main/examples/testsuite-variation-tests) and the [content-type variation example](https://github.com/apideck-libraries/portman/tree/main/examples/testsuite-variation-content-types).

#### integrationTests options

- **name (String)** : As Integration tests will normally contain multiple operations, this is the folder name that will be generated in the Integration Tests folder in your Postman collection.
- **operations (Array)** : Array of operations to be performed
  - **openApiRequest (String | optional)** : Default request content type for the operation's variations. A variation can override it with its own `openApiRequest`.

### Portman - `contentTests` properties

Content tests will validate if the response property values will match the expected defined values.
While the Portman `tests` verify the "contract" of the API, the `contentTests` will verify the content of the API.

#### contentTests options

- **openApiOperationId (String)** : References to the OpenAPI operationId. (example: `leadsAll`)
- **openApiOperationIds (Array)** : References to an array of OpenAPI operationIds, example: `['leadsAll', 'companiesAll', 'contactsAll']`
- **openApiOperation (String)** : References to a combination of the OpenAPI method & path (example: `GET::/crm/leads`)
- **excludeForOperations (Array | optional)** : References to OpenAPI operations that will be skipped for targeting, example: `["leadsAdd", "GET::/crm/leads/{id}"]`

- **responseBodyTests (Array)** : Array of key/value pairs of properties & values in the Postman response body.

  - **key (String)** : The key that will be targeted in the response body to check if it exists. 
    - To look up a key within in array of objects, you can use an array index (example `data.websites[0].url`) or a * wildcard (example: `data.websites[*].url`) which uses the `value` to match an object in an array. 
    - To test a response body that is a single value instead of a JSON object, set this to '.'
  - **value (String)** : The value that will be used to check if the value in the response body property matches.
  - **contains (String)** : The value that will be used to check if the value is present in the value of the response body property.
  - **oneOf (String[],Number[],Boolean[])** : The value that will be used to check one of the values is matching the response body property.
  - **length (Number)** : The number that will be used to check if the value of the response body property (string/array) has a length of the defined number.
  - **minLength (Number)** : The number that will be used to check if the value of the response body property (string/array) has a minimum length of the defined number.
  - **maxLength (Number)** : The number that will be used to check if the value of the response body property (string/array) has a maximum length of the defined number.
  - **notExist (Boolean)** : The inverse of the key check that verify if the key does not exist in the response body.
  - **assert (String)** : A custom Postman assertion to check if the value in the response body property matches with the provided assertion (example: `not.to.be.null`).
  
- **responseHeaderTests (Array)** : Array of key/value pairs of properties & values in the Postman response header.
  - **key (String)** : The header name that will be targeted in the response header to check if it exists.
  - **value (String)** : The value that will be used to check if the value in the response header matches.
  - **contains (String)** : The value that will be used to check if the value is present in the value of the response header.
  - **oneOf (String[],Number[],Boolean[])** : The value that will be used to check one of the values is matching the value of the response header.
  - **length (Number)** : The number that will be used to check if the value of the response header has a length of the defined number of characters.
  - **minLength (Number)** : The number that will be used to check if the value of the response header has a minimum length of the defined number of characters.
  - **maxLength (Number)** : The number that will be used to check if the value of the response header has a maximum length of the defined number of characters.
  - **notExist (Boolean)** : The inverse of the key check that verify if the key does not exist in the response header.
  - **assert (String)** : A custom Postman assertion to check if the value in the response header matches with the provided assertion (example: `not.to.be.null`).

For more details, review the [content-tests example](https://github.com/apideck-libraries/portman/tree/main/examples/testsuite-content-tests).

### Portman - `extendTests` properties

When you need to add additional tests or overwrite the Portman-generated test, you can use the `extendTests` to define the raw Postman tests.
Anything added in the `tests` array will be added to the Postman test scripts.

#### extendTests options

- **openApiOperationId (String)** : References to the OpenAPI operationId. (example: `leadsAll`)
- **openApiOperationIds (Array)** : References to an array of OpenAPI operationIds, example: `['leadsAll', 'companiesAll', 'contactsAll']`
- **openApiOperation (String)** : References to a combination of the OpenAPI method & path (example: `GET::/crm/leads`)
- **excludeForOperations (Array | optional)** : References to OpenAPI operations that will be skipped for targeting, example: `["leadsAdd", "GET::/crm/leads/{id}"]`

- **tests (Array)** : Array of additional Postman test scripts.  Values can be the script content or path to the script file (with `file:` prefix).
- **overwrite (Boolean true/false | Default: false)** : Resets all generateTests and overwrites them with the defined tests from
  the `tests` array.
- **append (Boolean true/false | Default: true)** : Place the tests after (append) or before (prepend) all generated tests.

<hr>

### Portman - `assignVariables` properties

The "assignVariables" allows you to set Postman collection variables for easier automation.

#### assignVariables options

- **openApiOperationId (String)** : Reference to the OpenAPI operationId for which the Postman pm.collectionVariables will be set. (example: `leadsAll`)
- **openApiOperationIds (Array)** : References to an array of OpenAPI operationIds, for which the Postman pm.collectionVariables will be set. example: `['leadsAll', 'companiesAll', 'contactsAll']`
- **openApiOperation (String)** : Reference to the combination of the OpenAPI method & path, for which the Postman pm.collectionVariables will be set. (example: `GET::/crm/leads`)
- **excludeForOperations (Array | optional)** : References to OpenAPI operations that will be skipped for targeting, example: `["leadsAdd", "GET::/crm/leads/{id}"]`

- **collectionVariables (Array)** : Array of key/value pairs to set the Postman collection variables.
  - **responseBodyProp (String)** : The property for which the value will be taken from the response body and set the value as the pm.collectionVariables value. To store the root level, use `.` as key.
  - **responseHeaderProp (String)** : The property for which the value will be taken from the response header and set the value as the pm.collectionVariables value.
  - **requestBodyProp (String)** : The property for which the value will be taken from the request body and set the value as the pm.collectionVariables value.
  - **value (String)** : The defined value that will be set as the pm.collectionVariables value. The value can be generated using template expressions.  For the full list of template expressions, check the [Assign & Overwrite example](https://github.com/apideck-libraries/portman/tree/main/examples/testsuite-assign-overwrite#template-expressions)
  - **name (string OPTIONAL |  Default: <operationId>.<varProp>)** : The desired name that will be used to as the Postman variable name. If the `name` is not provided, Portman will generate a variable name, using the `<operationId>.<varProp>`. You can pass your own template expressions, to dynamically generate variable names. The template can contain the following dynamic expressions: `<operationId>` results in the OpenAPI operation ID (example `leadsAdd`), `<path>` results in the OpenAPI operation ID (example `/crm/leads`), `<pathRef>` results in the Portman operation (example `POST::/crm/leads_POST`), `<method>` results in the OpenAPI method (example `GET`), `<opsRef>` results in the OpenAPI `operationId` with a fallback to the `pathRef` in case the OpenAPI does not contain an operation ID. For the full list of dynamic expressions, check the [Assign & Overwrite example](https://github.com/apideck-libraries/portman/tree/main/examples/testsuite-assign-overwrite#template-expressions).

For more details, review the [Assign variables example](https://github.com/apideck-libraries/portman/tree/main/examples/testsuite-assign-variables) and [Assign & Overwrite example](https://github.com/apideck-libraries/portman/tree/main/examples/testsuite-assign-overwrite#template-expressions).

<hr>

### Portman - `overwrites` properties

To facilitate automation, you might want to modify properties with "randomized" or specific values. The overwrites are mapped based on the OpenAPI operationId or OpenAPI Operation reference.

#### overwrites options

- **openApiOperationId (String)** : Reference to the OpenAPI operationId for which the Postman request will be overwritten or extended. (example: `leadsAll`)
- **openApiOperationIds (Array)** : References to an array of OpenAPI operationIds, for which the Postman request will be overwritten or extended (example: `['leadsAll', 'companiesAll', 'contactsAll']`)
- **openApiOperation (String)** : Reference to combination of the OpenAPI method & path, for which the Postman request will be overwritten or extended (example: `GET::/crm/leads`)
- **excludeForOperations (Array | optional)** : References to OpenAPI operations that will be skipped for targeting. (example: `["leadsAdd", "GET::/crm/leads/{id}"]`)

- **overwriteRequestBaseUrl (Object)** :

  Key/value pair to overwrite the Postman Request Base URL.

  - **value (String)** : The value that will be used to overwrite/extend the value in the request base URL. (example: `https://example.com` or `{{baseUrl}}`).
  - **overwrite (Boolean true/false | Default: true)** : Overwrites the request base URL value OR attach the value to the original request base URL value.
  - **remove (Boolean true/false | Default: false)** : Removes the targeted request base URL from Postman.

- **overwriteRequestQueryParams (Array)** :

  Array of key/value pairs to overwrite in the Postman Request Query params.

  - **key (String)** : The key that will be targeted in the request Query Param to overwrite/extend. Supports wildcard * to match any sequence of characters. For example, `filter[*]` matches `filter[0]`, `filter[1]`, etc.
  - **value (String)** : The value that will be used to overwrite/extend the value in the request Query Param OR use the [Postman Dynamic variables](https://learning.Postman.com/docs/writing-scripts/script-references/variables-list/) to use dynamic values like `{{$guid}}` or `{{$randomInt}}`. Supports also templating to generate variable names. The template can contain the following dynamic expressions: `<operationId>` results in the OpenAPI operation ID (example `leadsAdd`), `<path>` results in the OpenAPI operation ID (example `/crm/leads`), `<pathRef>` results in the Portman operation (example `POST::/crm/leads_POST`), `<method>` results in the OpenAPI method (example `GET`), `<opsRef>` results in the OpenAPI `operationId` with a fallback to the `pathRef` in case the OpenAPI does not contain an operation ID. For the full list of dynamic expressions, check the [Assign & Overwrite example](https://github.com/apideck-libraries/portman/tree/main/examples/testsuite-assign-overwrite#template-expressions).
  - **overwrite (Boolean true/false | Default: true)** : Overwrites the request query param value OR attach the value to the original request query param value.
  - **disable (Boolean true/false | Default: false)** : Disables the request query param in Postman.
  - **remove (Boolean true/false | Default: false)** : Removes the targeted request query param from Postman.
  - **insert (Boolean true/false | Default: true)** : Insert additional the request query param in Postman that are not present in OpenAPI.
  - **description (String)** : Overwrites the request query param description in Postman.

- **overwriteRequestPathVariables (Array)** :

  Array of key/value pairs to overwrite in the Postman Request Path Variables.

  - **key (String)** : The key that will be targeted in the request Path variables to overwrite/extend.
  - **value (String)** : The value that will be used to overwrite/extend the value in the request path variable OR use the [Postman Dynamic variables](https://learning.Postman.com/docs/writing-scripts/script-references/variables-list/) to use dynamic values like `{{$guid}}` or `{{$randomInt}}`. Supports also templating to generate variable names. The template can contain the following dynamic expressions: `<operationId>` results in the OpenAPI operation ID (example `leadsAdd`), `<path>` results in the OpenAPI operation ID (example `/crm/leads`), `<pathRef>` results in the Portman operation (example `POST::/crm/leads_POST`), `<method>` results in the OpenAPI method (example `GET`), `<opsRef>` results in the OpenAPI `operationId` with a fallback to the `pathRef` in case the OpenAPI does not contain an operation ID. For the full list of dynamic expressions, check the [Assign & Overwrite example](https://github.com/apideck-libraries/portman/tree/main/examples/testsuite-assign-overwrite#template-expressions).
  - **overwrite (Boolean true/false | Default: true)** : Overwrites the request path variable value OR attaches the value to the original request Path variable value.
  - **remove (Boolean true/false | Default: false)** : Removes the targeted request path variable from Postman.
  - **insert (Boolean true/false | Default: true)** : Insert additional the request path variable in Postman that are not present in OpenAPI.
  - **description (String)** : Optional, Overwrites the request path variable description in Postman.

- **overwriteRequestHeaders (Array)** :

  Array of key/value pairs to overwrite in the Postman Request Headers.

  - **key (String)** : The key that will be targeted in the request Headers to overwrite/extend.
  - **value (String)** : The value that will be used to overwrite/extend the value in the request headers OR use the [Postman Dynamic variables](https://learning.Postman.com/docs/writing-scripts/script-references/variables-list/) to use dynamic values like `{{$guid}}` or `{{$randomInt}}`. Supports also templating to generate variable names. The template can contain the following dynamic expressions: `<operationId>` results in the OpenAPI operation ID (example `leadsAdd`), `<path>` results in the OpenAPI operation ID (example `/crm/leads`), `<pathRef>` results in the Portman operation (example `POST::/crm/leads_POST`), `<method>` results in the OpenAPI method (example `GET`), `<opsRef>` results in the OpenAPI `operationId` with a fallback to the `pathRef` in case the OpenAPI does not contain an operation ID. For the full list of dynamic expressions, check the [Assign & Overwrite example](https://github.com/apideck-libraries/portman/tree/main/examples/testsuite-assign-overwrite#template-expressions).
  - **overwrite (Boolean true/false | Default: true)** : Overwrites the request header value OR attaches the value to the original request header value.
  - **disable (Boolean true/false | Default: false)** : Disables the request header in Postman.
  - **remove (Boolean true/false | Default: false)** : Removes the targeted request header from Postman.
  - **insert (Boolean true/false | Default: true)** : Insert the additional request header in Postman that are not present in OpenAPI.
  - **description (String)** : Overwrites the request header description in Postman.

- **overwriteRequestBody (Array)** :

  Array of key/value pairs to overwrite in the Postman Request Body.

  **Applicable for request body types: JSON/form-data/x-www-form-urlencoded**
  - **key (String)** : The key that will be targeted in the request body to overwrite/extend. Use the `.` notation to target nested properties. To target the root level, use `.` as key.
  - **value (Any)** : The value that will be used to overwrite/extend the key in the request body OR use the [Postman Dynamic variables](https://learning.Postman.com/docs/writing-scripts/script-references/variables-list/) to use dynamic values like `{{$guid}}` or `{{$randomInt}}`. The value can be a text/number/boolean/array/object or Postman variable (to pass the Postman variable as type boolean or number, use `{{{variableName}}}` surrounded by 3x {{{ and 3x }}}). Supports also templating to generate variable names. The template can contain the following dynamic expressions: `<operationId>` results in the OpenAPI operation ID (example `leadsAdd`), `<path>` results in the OpenAPI operation ID (example `/crm/leads`), `<pathRef>` results in the Portman operation (example `POST::/crm/leads_POST`), `<method>` results in the OpenAPI method (example `GET`), `<opsRef>` results in the OpenAPI `operationId` with a fallback to the `pathRef` in case the OpenAPI does not contain an operation ID. For the full list of dynamic expressions, check the [Assign & Overwrite example](https://github.com/apideck-libraries/portman/tree/main/examples/testsuite-assign-overwrite#template-expressions).
  - **overwrite (Boolean true/false | Default: true)** : Overwrites the request body value OR attaches the value to the original request body value.
  - **remove (Boolean true/false | Default: false)** : Removes the request body property, including the value.

  **Applicable for request body types: form-data/x-www-form-urlencoded**
  - **insert (Boolean true/false | Default: true)** : Insert the additional request form key/value in Postman that are not present in OpenAPI.
  - **description (String)** : Overwrites the request form data description in Postman.

- **overwriteRequestSecurity (Object)** :

  A Postman RequestAuthDefinition object that will be applied to the request.The security overwrites provides a number of security types:

  - **remove (Boolean true/false | Default: false)** : Unsets the Authorization type in Postman.

  - **apiKey**: The API key auth will send a key-value pair to the API either in the request headers or query parameters.
    - **value (String)** : The value that will be inserted as the Postman apiKey value. It can be a plain value or a Postman variable.
    - **key (String | optional)** : The "key" value that will be inserted in the Postman apiKey key field. It can be a plain value or a Postman variable.
    - **in (String | optional)** : The "in" value that defines where the Api Key will be added in the Postman request Header or Query params. Postman supports `header` for "Header" or `query` for "Query Params".

  ```json
  "overwriteRequestSecurity": {
        "apiKey": {
          "value": "{{apiKey}}"
        }
      }
  ```

  - **bearer**: The bearer tokens allow requests to authenticate using an access key, such as a JSON Web Token (JWT).
    - **token (String)** : The "token" that will be inserted as the Postman bearer token value. It can be a plain value or a Postman variable.

  ```json
  "overwriteRequestSecurity": {
        "bearer": {
          "token": "{{bearerToken}}"
        }
      }
  ```

  - **basic**: Basic authentication involves sending a verified username and password with your request.
    - **username (String)** : The username that will be inserted as the basic authentication username value
    - **password (String)** : The password that will be inserted as the basic authentication password value
  
  ```json
  "overwriteRequestSecurity": {
        "basic": {
          "username": "{{username}}",
          "password": "{{password}}",
        }
      }
  ```
  
  - **Postman security options**: Overwrite/Insert Postman authorization settings.
    - **Postman Type (Array)** : The Postman authorization option type. Supported types are: `awsv4`, `digest`, `edgegrid`, `ntlm`, `oauth1`, `oauth2`
      - **Attributes** : key/value/type as defined in Postman (the easiest way to define it, is to set it manually in Postman, export the collection and extract the matching values from the JSON file).

For more details, review the [Overwrites example](https://github.com/apideck-libraries/portman/tree/main/examples/testsuite-overwrites) and [Assign & Overwrite example](https://github.com/apideck-libraries/portman/tree/main/examples/testsuite-assign-overwrite#template-expressions).

<hr>

### Portman - `fuzzing` properties

> Fuzzing or fuzz testing is an automated software testing technique that involves providing invalid, unexpected, or random data as inputs to a computer program (a REST API in the case of Portman).

Fuzzing changes the requests (body, query params, ... ) to unexpected values in an effort to cause unexpected behavior and errors in the API response.
For Portman, we want to provide a simple form of Fuzzing, with the goal to trigger validation/error responses, which can be contract tested.
The automatic fuzzing is based on the OpenAPI request properties, where for each fuzzing variation a new Postman request will be generated, with optional contract tests.

The Fuzzing options describe the configuration setting for available OpenAPI fuzzing variations.

REMARKS:

- [Postman Dynamic variables](https://learning.Postman.com/docs/writing-scripts/script-references/variables-list/) are rendered before being fuzzed.
- Regular Postman variables are skipped from fuzzing.

#### fuzzing options

- **requestBody (Array)** :

  An array of fuzzing options for the Postman Request Body.

  REMARK: Fuzzing is only applicable for OpenAPI request bodies of media type: "application/json"

  - **requiredFields (Boolean)** : Removes the properties & values from the request body that are marked as "required" in OpenAPI.
  - **minimumNumberFields (Boolean)** : Changes the values of the numeric fields to a lower value than the defined "minimum" property in the OpenAPI document.
  - **maximumNumberFields (Boolean)** : Changes the value of the numeric fields to a higher value than the defined "maximum" property in the OpenAPI document.
  - **minLengthFields (Boolean)** : Changes the length of the value to a lower length than the defined "minLength" property in the OpenAPI document.
  - **maxLengthFields (Boolean)** : Changes the length of the value to a higher length than the defined "maxLength" property in the OpenAPI document.

- **requestQueryParams (Array)** :

  An array of fuzzing options for the Postman Request Query parameters.

  - **requiredFields (Boolean)** : Removes the properties & values from the request query params that are marked as "required" in OpenAPI.
  - **minimumNumberFields (Boolean)** : Changes the values of the numeric fields to a lower value than the defined "minimum" property in the OpenAPI document.
  - **maximumNumberFields (Boolean)** : Changes the value of the numeric fields to a higher value than the defined "maximum" property in the OpenAPI document.
  - **minLengthFields (Boolean)** : Changes the length of the value to a lower length than the defined "minLength" property in the OpenAPI document.
  - **maxLengthFields (Boolean)** : Changes the length of the value to a higher length than the defined "maxLength" property in the OpenAPI document.

- **requestHeaders (Array)** :

  An array of fuzzing options for the Postman Request Headers.

  - **requiredFields (Boolean)** : Removes the properties & values from the request headers that are marked as "required" in OpenAPI.
  - **minimumNumberFields (Boolean)** : Changes the values of the numeric fields to a lower value than the defined "minimum" property in the OpenAPI document.
  - **maximumNumberFields (Boolean)** : Changes the value of the numeric fields to a higher value than the defined "maximum" property in the OpenAPI document.
  - **minLengthFields (Boolean)** : Changes the length of the value to a lower length than the defined "minLength" property in the OpenAPI document.
  - **maxLengthFields (Boolean)** : Changes the length of the value to a higher length than the defined "maxLength" property in the OpenAPI document.

For more details, review the [fuzzing example](https://github.com/apideck-libraries/portman/tree/main/examples/testsuite-fuzzing-tests).

<hr>

### Portman scripts

Use `globals.scripts` for collection scripts and `operationScripts` for selected requests. Each entry has a `type`, `runtime` and `code`. Code can be inline or a file path prefixed with `file:`. The OpenCollection pipeline supports the generic configuration. The existing `globals.collectionPreRequestScripts`, `globals.collectionTestScripts` and `operationPreRequestScripts` remain Postman aliases.

```yaml
globals:
  scripts:
    - type: before-request
      runtime: portman
      code: file:./scripts/auth.js
operationScripts:
  - openApiOperationId: getUsers
    scripts:
      - type: before-request
        runtime: bruno
        code: 'req.setHeader("X-Tenant", bru.getVar("tenant"))'
```

Operation selectors also support `openApiOperationIds`, `openApiOperation` (for example `GET::/users`) and `excludeForOperations`. Scripts target `postman`, `bruno` or `portman`. Exporters omit scripts targeting another runtime and report a compatibility warning. The native runner supports only Portman `before-request` scripts. Other phases, including `after-response` and `tests`, produce a clear error before the main request is sent.

#### Native Portman pre-request scripts

Collection scripts run first, followed by request scripts in configuration order. Scripts see earlier edits and variable writes. Remaining templates are resolved after all scripts finish.

```javascript
const response = await portman.sendRequest({
  method: "POST",
  url: "{{baseUrl}}/token",
  body: { clientId: portman.variables.get("clientId") }
})
if (response.status !== 200) throw new Error("Token request failed")
portman.variables.set("token", response.json().token)
portman.request.headers.set("Authorization", "Bearer {{token}}")
```

The API provides `portman.variables.get/set/unset/resolve`, `portman.request`, and `portman.sendRequest`. The request contains `url`, `method`, `headers`, `query` (an array of `{name, value}`), and an optional `body`. Headers support direct property edits and `get/set/remove`. JSON bodies can be edited in place. Edit query entries through `request.query`; a query supplied in a new URL replaces entries with matching names. Variables retain JSON types and persist for subsequent requests in the run. `variables.get()` returns a copy of objects and arrays. Call `variables.set()` to save edits. `variables.resolve(value)` resolves templates in strings, arrays and objects using the current variables. Missing variables and cycles produce an error. Triple-brace values such as `{{{count}}}` resolve as raw JSON, preserving numbers, booleans, null and objects. Invalid raw JSON produces an error. `portman.env.get`, `console.log`, `crypto`, `URL`, `URLSearchParams`, `TextEncoder`, `TextDecoder`, `btoa` and `atob` are available. `portman.log` remains an alias for logging.

`sendRequest` accepts an HTTP or HTTPS URL, method, headers and optional body. Its response provides `status`, `headers`, `text()` and `json()`. Redirects are not followed. Each script is limited to 10 additional requests and 5 seconds by default. Worker messages are limited to 1 MiB each. Logs are truncated at 64 KiB per request with a `[truncated]` marker. Library callers can set `scriptTimeoutMs` in native run options. Script errors identify the failing script and prevent the main request from being sent. Logs written before the failure remain in the run report.

For body signing, sign the exact string assigned to the request. This also handles JSON bodies containing unquoted templates, which the script receives as text.

When scripts resolve or edit JSON bodies, send IDs above `Number.MAX_SAFE_INTEGER` as strings if the API allows it, since JavaScript numbers can lose precision.

```javascript
const resolved = portman.variables.resolve(portman.request.body)
const body = typeof resolved === "string" ? resolved : JSON.stringify(resolved)
portman.request.body = body

const key = await crypto.subtle.importKey(
  "raw", new TextEncoder().encode(portman.variables.get("signingKey")),
  { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
)
const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body))
portman.request.headers.set("X-Signature",
  Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, "0")).join("")
)
```

The request URL excludes query entries, which are available in `request.query`. If a signature includes query parameters or encoded path values, construct the canonical URL using the same encoding required by your API.

Scripts run in a worker thread. Use trusted scripts only. Node's VM and worker threads do not provide a security boundary against hostile code. Scripts can access addresses reachable by the runner, so restrict network access in the deployment environment when needed.

<hr>

### Portman - `globals` property

The configuration defined in the `globals` will be executed on the full Postman collection. This is handy if you need to do mass replacements of variables or specific words/keys/values in the full collection that cannot be overwritten per request.

#### globals options

- **stripResponseExamples (Default: false)** : Strip the response examples from the generated Postman collection.
- **variableCasing** : Change the casing of the auto-generated Postman variables. Supported values are: `camelCase`, `pascalCase`, `kebabCase`, `trainCase`, `snakeCase`, `adaCase`, `constantCase`, `cobolCase`, `dotNotation`. See the [Assign & Overwrite example](https://github.com/apideck-libraries/portman/tree/main/examples/testsuite-assign-overwrite#globals) for the different casing options.
- **separatorSymbol (Default: "::")** : Change the separator symbol for the auto-generated Postman testName description (Example: `[GET]::/crm/leads - Status code is 2xx`). Helpful when using the [postman-to-k6](https://github.com/apideck-libraries/postman-to-k6) converter.
- **scripts** : Generic collection scripts with `type`, `runtime` and `code`. See [Portman scripts](#portman-scripts).
- **collectionPreRequestScripts** : Array of scripts that will be injected as Postman Collection Pre-request Scripts that will be executed by Postman before every request in this collection. Values can be the script content or path to the script file (with `file:` prefix).
- **collectionTestScripts**: Array of scripts that will be injected as Postman Collection Test Scripts will be executed by Postman after every request in this collection. Values can be the script content or path to the script file (with `file:` prefix).
- **collectionVariables**: A map of key value pairs that will inserted as Postman collection variables.
- **keyValueReplacements** : A map of parameter key names that will have their values replaced with the provided Postman variables.
- **valueReplacements** : A map of values that will have their values replaced with the provided values.
- **rawReplacements** : Consider this a "search & replace" utility, that will search a string/object/... and replace it with another string/object/...
  This is very useful to replace data from the OpenAPI specification, before it is used in the Portman test automation generation.
- **portmanReplacements** : The "search & replace" utility right before the final Postman file is written, that will search a string/object/... and replace it with another string/object/...
  This is practical to replace any data from the generated Portman collection, before it is used in Postman / Newman test execution.
- **orderOfOperations** : The `orderOfOperations` is a list of OpenAPI operations, which is used by Portman to sort the Postman requests in the desired order, in their folder. The ordering from `orderOfOperations` is performed per folder. Items that are **not** defined in the `orderOfOperations` list will remain at their current order.
- **orderOfFolders** : The `orderOfFolders` is a list of Postman folder names, which is used by Portman to sort the Postman folders in the desired order. Folders that are **not** defined in the `orderOfFolders` list will remain at their current order, after the re-order folders.
- **securityOverwrites** : Overwrite of the OpenAPI Security Scheme Object (supported types: "apiKey", "http basic auth", "http bearer token") or inject a Postman authorization option (supported types: awsv4, digest, edgegrid, ntlm, oauth1, oauth2) on a collection level. 

  The security overwrites provides a number of security types:

  - **remove (Boolean true/false | Default: false)** : Unsets the Authorization type in Postman.
  
  - **apiKey**: The API key auth will send a key-value pair to the API either in the request headers or query parameters.
    - **value (String)** : The value that will be inserted as the Postman apiKey value. It can be a plain value or a Postman variable.
    - **key (String | optional)** : The "key" value that will be inserted in the Postman apiKey key field. It can be a plain value or a Postman variable.
    - **in (String | optional)** : The "in" value that defines where the Api Key will be added in the Postman request Header or Query params. Postman supports `header` for "Header" or `query` for "Query Params".
  
  ```json
  "securityOverwrites": {
        "apiKey": {
          "value": "{{apiKey}}"
        }
      }
  ```
  
  - **bearer**: The bearer tokens allow requests to authenticate using an access key, such as a JSON Web Token (JWT).
    - **token (String)** : The "token" that will be inserted as the Postman bearer token value. It can be a plain value or a Postman variable.
  
  ```json
  "securityOverwrites": {
        "bearer": {
          "token": "{{bearerToken}}"
        }
      }
  ```
  
  - **basic**: Basic authentication involves sending a verified username and password with your request.
    - **username (String)** : The username that will be inserted as the basic authentication username value
    - **password (String)** : The password that will be inserted as the basic authentication password value
  
  ```json
  "securityOverwrites": {
        "basic": {
          "username": "{{username}}",
          "password": "{{password}}",
        }
      }
  ```
  
  - **Postman security options**: Overwrite/Insert Postman authorization settings.
    - **Postman Type (Array)** : The Postman authorization option type. Supported types are: `awsv4`, `digest`, `edgegrid`, `ntlm`, `oauth1`, `oauth2`
      - **Attributes** : key/value/type as defined in Postman (the easiest way to define it, is to set it manually in Postman, export the collection and extract the matching values from the JSON file). 
  
  ```json
  {
    "globals": {
      "securityOverwrites": {
        "oauth1": [
          {
            "key": "addEmptyParamsToSign",
            "value": true,
            "type": "boolean"
          },
          {
            "key": "timestamp",
            "value": "1461319769",
            "type": "string"
          },
          {
            "key": "nonce",
            "value": "ik3oT5",
            "type": "string"
          },
          {
            "key": "consumerSecret",
            "value": "D+EdQ-gs$-%@2Nu7",
            "type": "string"
          },
          {
            "key": "consumerKey",
            "value": "RKCGzna7bv9YD57c",
            "type": "string"
          },
          {
            "key": "signatureMethod",
            "value": "HMAC-SHA1",
            "type": "string"
          },
          {
            "key": "version",
            "value": "1.0",
            "type": "string"
          },
          {
            "key": "addParamsToHeader",
            "value": false,
            "type": "boolean"
          }
        ]
      }
    }
  }
  ```

For more details on the `globals` configuration options , review the [globals example](https://github.com/apideck-libraries/portman/tree/main/examples/portman-globals) and [ordering example](https://github.com/apideck-libraries/portman/tree/main/examples/postman-ordering)

## Intentional migration differences

- The OpenCollection pipeline preserves an explicitly configured `Accept` header. The v1 pipeline may replace it with a media type from the OpenAPI responses.
- Removing query parameters with a wildcard removes all matching entries. The v1 pipeline ignores wildcard removal.
- `keyValueReplacements` accepts `bearerToken` to replace the bearer token. The v1 pipeline leaves the authentication value unchanged.
- An operation with several tags is added to the folder of its first tag. The v1 pipeline adds a copy to the folder of every tag.
- Basic and digest authentication use the `{{username}}` and `{{password}}` variables. The v1 pipeline uses `{{basicAuthUsername}}`, `{{basicAuthPassword}}`, `{{digestAuthUsername}}` and `{{digestAuthPassword}}`. Rename these variables in your environments. In an environment file, use `PORTMAN_USERNAME` and `PORTMAN_PASSWORD`.

The `Example` and `Schema` parameter resolution modes are supported. In Example mode, missing request examples use defaults, enum values and deterministic values for common types, formats and constraints. The converter warns when it cannot generate a suitable value. Schema mode uses deterministic enum selection and typed placeholders. The converter repairs a single media type whose `schema`, `example`, `examples` or `encoding` fields were indented beside it, and records a warning. Ambiguous malformed media types still fail validation.

Pattern-based examples support literals, ASCII character classes and negated classes, `.`, `\d`, `\w`, `\s`, `\D`, `\W`, `\S`, bounded repetitions and simple alternatives such as `(?:EUR|USD)`. Groups may be followed by `?`, as in `^(\+1)?\d{10}$`. Nested groups and other group quantifiers are unsupported. Examples prefer a nonempty value when the pattern permits one. Generated strings are limited to 4,096 characters. Complex or unsupported patterns produce a warning requesting an explicit example.

Authentication settings representable in OpenCollection are mapped into the request model. Postman-only authentication settings are retained for Postman exports and cause an error for OpenCollection exports when they cannot be represented.

Library callers can supply an input converter to `convert(options, baseUrl, converter)` or register an output plugin with `registerOutputPlugin(name, plugin)`. The exported `InputConverter` and `OutputPlugin` interfaces define these boundaries.

## Run Newman externally

Portman no longer bundles Newman. Export a Postman collection and run Newman in your own project.

```sh
npm install --save-dev newman
portman -l api.yaml -o collection.json
npx newman run collection.json --ignore-redirects --reporters cli,json --reporter-json-export newman-report.json
```

Pass Newman options and reporters directly to Newman. Newman continues after failures by default. Avoid `--bail` to collect all failures. Use `--ignore-redirects` to test 3xx responses directly. The deprecated `--runNewman` flag exits with an error after export because no tests were run.

The deprecated `--jsonReport` option no longer writes a Newman report. Use Newman's JSON reporter in your own project, or use `--runPortman --portmanReport <path>` for a native report.

<hr>

## Configure automatic upload to Postman App

> REMARK: Portman does **not** require you to have a Postman account.

In case you want to sync the generated Postman collection with the Postman app (`portman --syncPostman`), you would need a Postman account since Portman leverages the Postman API to sync the collection.

This can be a "free" Postman account or any of the paid [Postman plans](https://www.postman.com/pricing/).

The generated Postman collection can always be [imported manually](https://learning.postman.com/docs/getting-started/importing-and-exporting-data/#importing-data-into-postman), without a Postman account.

To enable automatic uploads of the generated Postman collection through Portman, follow these steps:

1. Get your Postman API key

![Documentation Pipeline](https://raw.githubusercontent.com/apideck-libraries/portman/main/docs/img/postman-automation-0.png)

![Documentation Pipeline](https://raw.githubusercontent.com/apideck-libraries/portman/main/docs/img/postman-automation-1.png)

![Documentation Pipeline](https://raw.githubusercontent.com/apideck-libraries/portman/main/docs/img/postman-automation-2.png)

2. Goto the root folder of your project

3. Copy [env-postman-app-example](./.env-postman-app.example) as `.env` in the root folder of your project

4. Enter your Postman API key in a local `.env` file, as `POSTMAN_API_KEY=[replace with Postman api key]`

Next to the Postman API key, you can also pass along the Postman Workspace name & the specific Postman Collection UID.

Supported Postman API .ENV variables:

- **POSTMAN_API_KEY** : Postman API key
- **POSTMAN_WORKSPACE_NAME** : Postman Workspace name to target the upload of the generated Postman collection
- **POSTMAN_COLLECTION_UID** : Postman collection UID to upload with the generated Postman collection

The `POSTMAN_WORKSPACE_NAME` & `POSTMAN_COLLECTION_UID` variables can also be set as CLI Options `--postmanWorkspaceName` & `--postmanUid` , which will overrule the variables defined in the .ENV file.

> **RECOMMENDATION**: Do not commit the `.env` file in any versioning system like GIT if it contains confidential credentials.

# Credits

Portman started as a PR on the handy [openapi-to-postman](https://github.com/postmanlabs/openapi-to-postman) package to generate basic Postman tests from the OpenAPI specification.

[Apideck](https://www.apideck.com/) immediately saw the PR's value and collaborated with the original author, [Tim Haselaars](https://github.com/thim81), to adopt the functionality and extend the options & tooling to create "Portman".

The goal of Portman is to drive API automation by 'porting' a static OpenAPI document to a dynamic Postman collection that includes a powerful testing suite with variable requests, bodies and more. All this while being easy to configure & ready to use.

Portman is a valuable tool in any OpenAPI workflow, for local development or as part of a CI/CD automation pipeline.

Credits for this package for the hard work of [Nick Lloyd](https://github.com/nicklloyd) and [Tim Haselaars](https://github.com/thim81).

# Related projects

Open-source tools from the Portman maintainers that fit around it:

- [openapi-format](https://github.com/thim81/openapi-format): format, sort and filter OpenAPI documents. Portman uses it for its filtering options.
- [postman-to-k6](https://github.com/apideck-libraries/postman-to-k6): convert the Postman collection Portman generates into a k6 load test. See the [postman-to-k6 example](./examples/postman-to-k6).
- [Inspectr](https://github.com/inspectr-hq/inspectr): inspect API requests, MCP server calls and webhook events while you debug.

For AI coding agents:

- **Docs MCP server:** `https://getportman.com/mcp` gives agents the Portman docs, config templates and comparisons (`claude mcp add --transport http portman-docs https://getportman.com/mcp`).
- **Agent skill:** `npx skills add apideck/api-skills --skill apideck-portman`.
- **Config schema:** `https://getportman.com/schema/portman-config.json` for editor and agent validation.

# Resources

A collection of blog posts and resources about Portman

- https://www.andmore.dev/blog/getting-started-portman/ by [andmoredev](https://github.com/andmoredev)
- https://itnext.io/automating-api-testing-with-portman-postman-and-newman-ec1a869cbc99 by Tyler Owen
- https://www.codecentric.de/wissens-hub/blog/charge-your-apis-volume-3-optimizing-api-testing-with-contract-testing by [Daniel Kocot](https://github.com/danielkocot)
- https://blog.apideck.com/portman-api-testing by [Chris Wood](https://www.linkedin.com/in/sensiblewood/)
- https://dev.to/oneadvanced/api-provider-contract-testing-for-all-with-portman-openapi-and-postman-4ll1 by [Alex Savage](https://github.com/savage-alex)
- https://github.com/thim81/spec-driven-openapi-contract-performance-testing by [Tim Haselaars](https://github.com/thim81)
- https://www.codecentric.de/wissens-hub/blog/charge-your-apis-volume-25-contract-testing by Pasquale Brunelli
- https://qase.io/blog/automated-contract-testing/amp/ Contract Testing in Action by Kirill Ivliev
