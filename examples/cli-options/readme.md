# Portman CLI options

This example contains the setup of Portman where all the Portman CLI options are managed via a JSON/YAML file.

_use-case_: Run portman in CI/CD pipeline and pass the CLI options as part of a versioning system like GIT.

## CLI usage

Portman CLI options settings in JSON format
```ssh
portman --cliOptionsFile ./examples/cli-options/portman-cli-options.json
```

Portman CLI options settings in YAML format
```ssh
portman --cliOptionsFile ./examples/cli-options/portman-cli-options.yaml
```

## Portman CLI options settings

./examples/cli-options/portman-cli-options.json >>

```json
{
  "local": "./examples/cli-options/crm.openapi.yml",
  "baseUrl": "http://localhost:3050",
  "output": "./examples/cli-options/crm.postman.json",
  "portmanConfigFile": "./examples/cli-options/portman-config.crm.json",
  "postmanConfigFile": "./examples/cli-options/postman-config.crm.json",
  "envFile": "./examples/cli-options/.lead.env",
  "includeTests": true,
  "syncPostman": false,
  "syncPostmanCollectionIds": false,
  "runNewman": false,
  "oaRename": "CRM API - Test suite"
}
```

./examples/cli-options/portman-cli-options.yaml >>

```yaml
local: ./examples/cli-options/crm.openapi.yml
baseUrl: 'http://localhost:3050'
output: ./examples/cli-options/crm.postman.json
portmanConfigFile: ./examples/cli-options/portman-config.crm.json
postmanConfigFile: ./examples/cli-options/postman-config.crm.json
envFile: ./examples/cli-options/.lead.env
includeTests: true
syncPostman: false
syncPostmanCollectionIds: false
runNewman: false
oaRename: 'CRM API - Test suite'
```

## Example explained

In our example, we want to define all the CLI options upfront and store it in GIT, so that it can be executed in a CI/CD
pipeline

- **local**: refers to the local OpenAPI file location to port to postman collection (examples/cli-options/crm.openapi.yml)
- **baseUrl**: overrides spec baseUrl with the defined value to use in the test suite
- **output**: refers to the location where the generated Postman collection file be stored (examples/cli-options/crm.postman.json)
- **portmanConfigFile**: refers to the portman configuration file with Portman settings, like Postman values to be replaced,
  overwritten, ... (examples/cli-options/portman-config.crm.json). This can be in JSON or YAML format.
- **postmanConfigFile**: refers to the [openapi-to-postman configuration file](https://github.com/postmanlabs/openapi-to-postman/blob/develop/OPTIONS.md) location with settings on how to transform and
  organize the Postman collection (examples/cli-options/postman-config.crm.json)
- **envFile**: refers to the .env file you want to use for environment variable injection (/examples/cli-options/.env)
- **includeTests**: a toggle to generate Postman tests based on the OpenAPI specification
- **postmanUid**: refers to the collection ID to upload the generated collection to your postman app
- **syncPostman**: a toggle to upload the newly created collection to the Postman app
- **syncPostmanCollectionIds**: Synchronises the IDs of newly created postman collections with those already on Postman, useful when you want to use Postman pull request.  
:warning: ***If you have not specified example in some properties in your OpenApi schemas***, the ids of the response examples will be kept but the property values will be generated again by the faker when using `openapi-to-postman` and you will still have a lot of changes in your pull request.
  To avoid this, you need to add the exampleParametersResolution option with the value "Schema" which will set the type of the property instead of a fake example
  (This could be resolved when the schemaFaker option is [available](https://github.com/postmanlabs/openapi-to-postman/blob/b2669837a9ee8c855b161ac3154905253d14c3d2/lib/schemapack.js#L60) on `openapi-to-postman`).
- **oaRename**: Change the OpenAPI title & Postman collection name to 'CRM API - Test suite'. This might be handy if you want to have your original Postman collection and your Portman generated Postman collection as separate collections.

### syncPostmanCollectionIds  

BEFORE
![](./images/postman-sync-postman-collection-ids-disabled.png)

AFTER
![](./images/postman-sync-postman-collection-ids-enabled.png)

## Run the exported collection with Newman

Portman exports the collection. Run Newman separately in your project after
exporting, using the Newman CLI and its options file.

```sh
portman --cliOptionsFile ./examples/cli-options/portman-cli-options-newman.json
npx newman run ./examples/cli-options/crm.postman.json \
  --environment ./tmp/crm/postman-dev.env.json \
  --iteration-count 5 --ignore-redirects
```

To write a JSON report alongside the CLI output, enable both reporters.

```sh
npx newman run ./examples/cli-options/crm.postman.json \
  --environment ./tmp/crm/postman-dev.env.json --ignore-redirects \
  --reporters cli,json --reporter-json-export newman-report.json
```

The environment file must exist at the configured path. The historical
[Newman options file](newman-options.json) includes `insecure` for local
testing, so review it before reusing its settings.

Portman no longer runs Newman. The deprecated `--runNewman` flag fails after
export. Use `--runPortman` for the native runner instead.
