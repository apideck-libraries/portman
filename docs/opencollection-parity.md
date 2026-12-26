# OpenCollection migration verification

The CLI defaults to the legacy pipeline. Use `--pipeline opencollection` to opt in while compatibility is being evaluated.

## Example comparisons

`src/__tests__/ExamplesPipelineParity.test.ts` runs each example's primary CLI configuration through both pipelines. It uses checked-in copies of repository-hosted resources so the comparisons work offline. Newman and synchronization are disabled during generation.

The comparisons check request fields, folder paths, top-level ordering, assertion titles, and assigned variable names and sources. JSON bodies are compared structurally and empty descriptions are treated alike. Assignment sources are read from generated scripts. Legacy request-body assignments embed literal values, so their paths are inferred from the request body when the value identifies a unique path.

Generated pre-request and test scripts run sequentially in the Postman sandbox with shared passing and failing response fixtures. The tests compare individual assertion outcomes and variable values. The fixtures cover selected responses, and external requests from scripts are disabled. Focused integration tests also execute generated collections with Newman and Bruno and exercise the native runner.

An empty OpenAPI security alternative, such as `security: [{}, {bearer: []}]`, permits anonymous access. The converter chooses that alternative and sends no credentials. Configure an explicit security overwrite when credentials are desired.

## Focused regression tests

`src/pipeline/tests/regressions.test.ts` covers overwrite defaults and templates, bearer variables, public authentication, folder ordering, wildcard checks, read-only request fields, descriptions, unmatched contract responses and stable request IDs. `src/__tests__/CliPipelineOptions.test.ts` exercises options files and explicit CLI overrides.

Run the comparisons with `npx jest --ci --runInBand src/__tests__/ExamplesPipelineParity.test.ts`.

## OpenCollection snapshots

`src/pipeline/tests/normalizedSnapshots.test.ts` snapshots the enriched model
for every example used by the parity suite. It records folder paths, request
data, structured assertions and assignments, and script metadata. Focused
snapshots also record Postman exports for authentication, overwrites,
assignments, checks and flows. Generated collection IDs are excluded.

The legacy example snapshots remain separate. Runtime behavior is checked by
the parity suites, since generated scripts can legitimately differ.

Run the new snapshots with

```sh
npx jest --ci --runInBand --no-coverage src/pipeline/tests/normalizedSnapshots.test.ts
```

Review snapshot changes before updating them with `--updateSnapshot`.
