# HTTP export example

This example uses the [Apideck CRM spec](../testsuite-contract-tests/crm.openapi.yml), a [Portman configuration](config.json) and a [filter](filter.json) that selects the two read-only lead operations. The [generated HTTP file](requests.http) contains portable requests. Portman warns that it omits the status checks.

Run this command from the repository root.

```sh
portman -l examples/testsuite-contract-tests/crm.openapi.yml -c examples/export-http/config.json --filterFile examples/export-http/filter.json --format http -o ./tmp/crm.http
```

Before sending requests, replace the example application and consumer IDs and supply your own `bearerToken` in your local HTTP client configuration. Keep API keys out of committed files.
