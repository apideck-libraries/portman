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

From the repository root, regenerate the Postman collection.

```sh
portman --cliOptionsFile examples/openapi-3.2/portman-cli-options.json
```

To generate the Bruno collection, use the same options with a directory output.
The destination must be absent or empty.

```sh
portman --cliOptionsFile examples/openapi-3.2/portman-cli-options.json \
  --format bruno --output examples/openapi-3.2/scalar-galaxy.bruno
```

Open `scalar-galaxy.bruno` as a collection in Bruno.

The API is fictional. Its server is not intended for live test execution.
