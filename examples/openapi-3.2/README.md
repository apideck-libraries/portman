# OpenAPI 3.2 with Scalar Galaxy

This example uses Scalar's fictional Galaxy API, pinned to
[Scalar revision 89d77d0](https://github.com/scalar/scalar/blob/89d77d0c9ffb0a30864290d1bb3cf9d274397f7b/packages/galaxy/src/documents/3.2.yaml).
The upstream document is included under the [MIT license](SCALAR-LICENSE).

From the repository root, prepare the example and generate a Postman collection.

```sh
node examples/openapi-3.2/prepare.cjs /tmp/scalar-galaxy.yaml
node bin/portman -l /tmp/scalar-galaxy.yaml --pipeline opencollection \
  --ignoreCircularRefs --portmanConfigFile examples/openapi-3.2/portman-config.json \
  -o /tmp/scalar-galaxy.postman.json
```

For OpenCollection output, add `--format opencollection` and choose a YAML output
path. For a Bruno directory, add `--format bruno` and choose a new or empty
directory as the output.

The preparation script keeps the planet collection and detail paths, including
`QUERY /planets` and the custom `COPY /planets/{planetId}` operation. It selects
bearer authentication and removes upstream Postman test scripts so Portman
generates the checks. The full upstream document also contains unsupported
querystring parameters and streaming item schemas. Circular references remain
in the document, so the command uses `--ignoreCircularRefs`. Schema validation
is not enabled in this example. Scalar Galaxy is fictional and its server is
not intended for live test execution.
