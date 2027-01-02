# Vitest export example

The [generated suite](generated/collection.test.ts) tests two read-only lead
operations from the [CRM spec](../testsuite-contract-tests/crm.openapi.yml).
The [Portman configuration](config.json) adds status, JSON and response schema checks. The
[filter](filter.json) selects the operations.

The generated tests use native `fetch`. Response schemas from the OpenAPI spec
are compiled with Ajv in `generated/utils/schema.ts` and checked in individual
Vitest tests. Install the test dependencies in the project running the suite.

~~~sh
npm install -D vitest ajv ajv-formats
~~~

Regenerate into a new or empty directory from the repository root.

~~~sh
portman -l examples/testsuite-contract-tests/crm.openapi.yml -c examples/export-vitest/config.json --filterFile examples/export-vitest/filter.json --format vitest -o ./tmp/crm-vitest
~~~

Run the checked-in suite with an API token, app ID, consumer ID and existing
lead ID.

~~~sh
PORTMAN_VARIABLES='{"bearerToken":"YOUR_TOKEN","appId":"YOUR_APP","consumerId":"YOUR_CONSUMER","leadId":"YOUR_LEAD_ID"}' npx vitest run examples/export-vitest/generated/collection.test.ts
~~~

The default target is the Apideck production API. Override `baseUrl` in
`PORTMAN_VARIABLES` to target a compatible test server. Keep real credentials
out of version control.
