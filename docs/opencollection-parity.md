# OpenCollection migration verification

The CLI defaults to the legacy pipeline. Use `--pipeline opencollection` to opt in while compatibility is being evaluated.

## Example comparisons

`src/__tests__/ExamplesPipelineParity.test.ts` runs each example's primary CLI configuration through both pipelines. It uses checked-in copies of repository-hosted resources so the comparisons work offline. Newman and synchronization are disabled during generation.

The reviewed list of observed differences lives in `src/__tests__/__snapshots__/ExamplesPipelineParity.test.ts.snap`. Each entry identifies the example, request, field, and legacy and OpenCollection values. Large bodies, headers, authentication settings, descriptions and scripts are represented by hashes. JSON bodies are compared structurally and empty descriptions are treated alike. Assertion titles and URLs remain visible. A change to either side fails the test until the differences are reviewed and the snapshot is updated.

The snapshots record remaining differences for investigation. Generated scripts can differ even when assertion titles match. Hash comparisons do not establish runtime equivalence. The focused runtime tests exercise generated collections with Newman and Bruno.

## Focused regression tests

`src/pipeline/regressions.test.ts` covers overwrite defaults and templates, bearer variables, public authentication, folder ordering, wildcard checks, read-only request fields, descriptions, unmatched contract responses and stable request IDs. `src/__tests__/CliPipelineOptions.test.ts` exercises options files and explicit CLI overrides.

Run the comparisons with `npx jest --runInBand src/__tests__/ExamplesPipelineParity.test.ts`. Review changes to both pipelines before updating snapshots.
