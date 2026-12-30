# Bruno export example

This example uses the [Apideck CRM spec](../testsuite-contract-tests/crm.openapi.yml), a [Portman configuration](config.json) and a [filter](filter.json) that selects the two read-only lead operations. The [generated Bruno collection](bruno/) includes status checks.

Run this command from the repository root. The output directory must be new or empty.

```sh
portman -l examples/testsuite-contract-tests/crm.openapi.yml -c examples/export-bruno/config.json --filterFile examples/export-bruno/filter.json --format bruno -o ./tmp/crm-bruno
```

The generated collection includes placeholder values for `bearerToken`, `appId` and `consumerId` in [collection.bru](bruno/collection.bru). Replace them in your local copy before sending requests. The [Production environment](bruno/environments/Production.bru) sets `baseUrl` to the Apideck API. Change it locally to target another server. Keep real credentials out of version control.

To run the list request from the generated collection directory, use

```sh
bru run "Leads/List leads.bru" --env Production
```

To run both requests, use `bru run -r --env Production` from the same directory.
