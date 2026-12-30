# Bruno export example

This example uses the [Apideck CRM spec](../testsuite-contract-tests/crm.openapi.yml), a [Portman configuration](config.json) and a [filter](filter.json) that selects the two read-only lead operations. The [generated Bruno collection](bruno/) includes status checks.

Run this command from the repository root. The output directory must be new or empty.

```sh
portman -l examples/testsuite-contract-tests/crm.openapi.yml -c examples/export-bruno/config.json --filterFile examples/export-bruno/filter.json --format bruno -o ./tmp/crm-bruno
```

In Bruno, set `bearerToken` in your local environment and replace the example application and consumer IDs. Keep API keys out of committed files. To run the list request from the generated collection directory, use

```sh
bru run "Leads/List leads.bru" --env Production
```
