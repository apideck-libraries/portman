# HTTP export example

This example uses the [Apideck CRM spec](../testsuite-contract-tests/crm.openapi.yml), a [Portman configuration](config.json) and a [filter](filter.json) that selects the two read-only lead operations. The [generated HTTP file](requests.http) contains portable requests. Portman warns that it omits the status checks.

Run this command from the repository root.

```sh
portman -l examples/testsuite-contract-tests/crm.openapi.yml -c examples/export-http/config.json --filterFile examples/export-http/filter.json --format http -o ./tmp/crm.http
```

The generated file declares `@baseUrl = https://unify.apideck.com` from the OpenAPI server URL. To choose a different server at export time, pass `--baseUrl` (or `-b`). For example, to export requests targeting a local server, run

```sh
portman -l examples/testsuite-contract-tests/crm.openapi.yml -c examples/export-http/config.json --filterFile examples/export-http/filter.json --format http --baseUrl http://localhost:3000 -o ./tmp/crm-local.http
```

The local server must implement the same CRM routes to send these requests. You can also edit the `@baseUrl` declaration at the top of an exported file. Both requests reference it as `{{baseUrl}}`. Use a URL without a trailing slash.

Before sending requests, replace the example application and consumer IDs. The requests use `Authorization: Bearer {{bearerToken}}`. The example configuration sets `globals.collectionVariables.bearerToken` to a placeholder, which Portman exports as a variable declaration.

```http
@baseUrl = http://localhost:3000
@bearerToken = YOUR_ACCESS_TOKEN
```

Replace `YOUR_ACCESS_TOKEN` in your local copy of the HTTP file and keep the file containing the token out of version control. You can also remove the placeholder declaration and supply `bearerToken` through your HTTP client's environment configuration. Portman does not require the token at export time.
