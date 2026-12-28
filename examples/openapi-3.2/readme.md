# OpenAPI 3.2 with Scalar Galaxy

This example adapts Scalar's fictional Galaxy API from
[revision 89d77d0](https://github.com/scalar/scalar/blob/89d77d0c9ffb0a30864290d1bb3cf9d274397f7b/packages/galaxy/src/documents/3.2.yaml)
under the [MIT license](SCALAR-LICENSE).

The checked-in subset includes standard methods, `QUERY /planets` and the
custom `COPY /planets/{planetId}` operation. It selects bearer authentication
and uses Portman contract checks in place of upstream Postman scripts.
Querystring parameters and streaming item schemas are excluded because they
are currently unsupported. Circular schema references remain, so the example
uses `ignoreCircularRefs`. Schema validation is not enabled in its config.
If enabled, Portman embeds resolvable recursive references in the generated
schema checks.

## Configuration

The example uses two configuration files. Run the commands below from the
repository root because the paths in the CLI options file are relative to the
current working directory.

### CLI options

[portman-cli-options.yml](./portman-cli-options.yml) controls the conversion.

```yaml
local: ./examples/openapi-3.2/scalar-galaxy.openapi.yml
output: ./examples/openapi-3.2/scalar-galaxy.postman.json
portmanConfigFile: ./examples/openapi-3.2/portman-openapi32-config.yml
pipeline: opencollection
ignoreCircularRefs: true
includeTests: true
syncPostman: false
```

- `local` selects the adapted OpenAPI document.
- `output` sets the default Postman collection path.
- `portmanConfigFile` selects the contract checks described below.
- `pipeline` uses OpenCollection as the intermediate request model.
- `ignoreCircularRefs` allows the document's circular references to be loaded.
- `includeTests` adds the configured checks to the generated collection.
- `syncPostman` keeps the output local without uploading it to Postman.

### Contract checks

[portman-openapi32-config.yml](./portman-openapi32-config.yml) defines the
checks Portman adds to the requests.

```yaml
version: 1.0
tests:
  contractTests:
    - openApiOperation: "*::/planets*"
      statusSuccess:
        enabled: true
    - openApiOperation: "*::/planets*"
      contentType:
        enabled: true
```

`version` identifies the Portman configuration version. Each
`openApiOperation` selector matches any HTTP method on paths beginning with
`/planets`, including the custom methods. `statusSuccess` checks for a 2xx
response. `contentType` checks the response Content-Type against the selected
media type in the OpenAPI definition when one is available. The example leaves
`schemaValidation` disabled. You can enable it to validate response schemas,
including recursive schemas whose references can be resolved.

## Generate the collections

From the repository root, regenerate the Postman collection.

```sh
portman --cliOptionsFile examples/openapi-3.2/portman-cli-options.yml
```

To generate the Bruno collection, use the same options with a directory output.
The destination must be absent or empty.

```sh
portman --cliOptionsFile examples/openapi-3.2/portman-cli-options.yml \
  --format bruno --output examples/openapi-3.2/scalar-galaxy.bruno
```

Open the generated `scalar-galaxy.bruno` directory as a collection in Bruno.

For a single Bruno collection JSON file, use `bruno-json` instead.

```sh
portman --cliOptionsFile examples/openapi-3.2/portman-cli-options.yml \
  --format bruno-json --output examples/openapi-3.2/scalar-galaxy.bruno.json
```

Import [scalar-galaxy.bruno.json](./scalar-galaxy.bruno.json) using Bruno's
collection import. The JSON includes the requests, scripts and environments.
Bruno generates fresh IDs on each conversion, so those IDs can change when
you regenerate the file.

The generated [Postman collection](./scalar-galaxy.postman.json) and
[Bruno JSON collection](./scalar-galaxy.bruno.json) contain the same seven requests.
Inspect the test scripts on `Query planets` or `Copy a planet` to see how the
checks are exported for each runtime. Authentication uses a bearer token
variable, which must be supplied for an authenticated request.

The API is fictional. Its server is not intended for live test execution.
