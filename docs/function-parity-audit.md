# Function-level behavioral parity audit

The legacy pipeline writes Postman scripts directly. The OpenCollection pipeline
builds structured operations and checks, then renders them through an output
plugin. The following mapping groups functions by behavior. A matching name or
snapshot alone does not establish behavioral parity.

## Mapping and evidence

| Legacy function or entry point | OpenCollection counterpart | Evidence |
| --- | --- | --- |
| `testResponseStatusSuccess`, `testResponseStatusCode`, `testResponseTime` | `core/checks/contract/checkResponseStatusSuccess`, `checkResponseStatusCode`, `checkResponseTime` | Both generated scripts run against successful, failing, empty and HTML responses. |
| `testResponseContentType`, `testResponseJsonBody`, `testResponseBodyEmpty` | `core/checks/contract/checkResponseContentType`, `checkResponseJsonBody`, `checkResponseBodyEmpty` | Same response fixtures, comparing assertion names and outcomes. |
| `testResponseJsonSchema`, `testResponseHeader` | `core/checks/contract/checkResponseJsonSchema`, `checkResponseHeader` | Same fixtures, including invalid JSON and missing headers. Additional response and schema cases are in `responseParity.test.ts`. |
| `testResponseBodyContent`, `testResponseHeaderContent` | `core/checks/checkResponseBodyContent`, `checkResponseHeaderContent` | Compare outcomes for matching and missing values. Further cases are in `featureParity.test.ts`. |
| `assignCollectionVariables` and the four `assignVarFrom*` functions | `core/variables/assignVariables` and `variables/sources/assignVarFrom*` | Compare assigned values and names on valid, empty and HTML responses. Fixed-value naming across operations has a regression test. |
| `overwriteRequestBaseUrl`, `overwriteRequestBody`, `overwriteRequestHeaders`, `overwriteRequestQueryParams`, `overwriteRequestPathVariables`, `overwriteRequestSecurity` | Corresponding functions in `core/overwrites` | Compare effective request values and authentication. `featureParity.test.ts`, `serverParity.test.ts` and `replacementParity.test.ts` cover additional cases. |
| `writeCollectionVariables`, collection scripts and `writeOperationPreRequestScripts`, `extendTest` | `core/globals`, `core/enrich` and the output renderer | Compare collection variables, script effects and assertion outcomes. |
| `VariationWriter`, `IntegrationTestWriter`, `Fuzzer` | `core/variations`, `core/integrations` and `core/fuzz` | Compare generated flow request values, folder paths, checks and fuzzed headers for selected configurations. |
| `TestSuite` operation selection and response selection | `core/selectOperations`, `core/selectors` and `core/checks/contractChecks` | Exercised through the pipeline in the focused and example parity suites. Selector and media combinations are not exhaustively compared. |
| `CollectionWriter` and Postman serialization | `core/enrich` and `generators/postman` | Example parity compares request fields, folders, order, assertion titles and variable sources. Other output formats have their own tests. |
| Collection security and request security overwrites | `core/globals/applyCollectionSecurity`, `core/overwrites/overwriteRequestSecurity`, `core/security` | Focused tests cover security branches and compare effective Postman auth. Native authentication has separate tests. |

## Differences and limits

The new pipeline prevents public operations with `security: []` from inheriting
collection credentials. Legacy can inherit the collection credentials in this
case. An anonymous security alternative is also treated as public. This behavior
is intentional and covered by authentication tests.

The audit corrected the fixed-variable counter so automatically named variables
remain distinct across operations in one assignment setting. The new parity
test exercises both pipelines with the same configuration.

These comparisons cover selected configurations and synthetic responses. They
do not prove equivalence for every OpenAPI schema, selector, script or runtime.
The Postman sandbox disables external requests. Native execution supports a
subset of authentication methods, and OAuth token acquisition is not exercised
by the authentication parity tests. TLS checks and Newman execution and
reporting are execution concerns outside this enrichment comparison.

## Reproduce

Run the focused comparisons with

```sh
npx jest --runInBand --no-coverage src/pipeline/tests/functionParity.test.ts src/pipeline/tests/authenticationParity.test.ts
```

Run the example comparisons with

```sh
npx jest --runInBand --no-coverage src/__tests__/ExamplesPipelineParity.test.ts
```

The authentication unit tests are in `core/security.test.ts`,
`core/globals/applyCollectionSecurity.test.ts`,
`core/overwrites/overwriteRequestSecurity.test.ts` and
`execution/nativeAuthentication.test.ts` under `src/pipeline`.
