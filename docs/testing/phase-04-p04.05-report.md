# P04.05 — Access Token management verification report

## Gate status

Engineering CI and the independent owner-run EXP-04.05 passed. On 2026-12-17 the owner explicitly accepted P04.05 and authorized merging PR [#5](https://github.com/valuetodays/envshelf/pull/5). No P04.06–P04.08 authorization is implied.

- Tested source: `c4e3848d061689d8fa724661533ae162be6fbab9`.
- Main baseline: `82d4e989d27db047bf40a2c9e3de6b04a033c27a`.
- [Push CI 49952564111](https://github.com/valuetodays/envshelf/actions/runs/49952564111) and [PR CI 49952570984](https://github.com/valuetodays/envshelf/actions/runs/49952570984): all four jobs completed successfully on the tested source, rechecked on 2026-12-17.
- This report and related progress/matrix/README updates are documentation-only, not a new owner-tested runtime revision.

## Implementation and review

The dedicated branch implements cookie-session-only management at six HTTP endpoints, a checked 32-byte random credential and digest-only persistence, one-time disclosure after commit, explicit collection grants, derived status, revision checks, atomic audit and cascade handling, and Settings / Access Tokens. The existing core OpenAPI is extended. Comparison against the main baseline shows no migration changes and no Migration 005. Export authorization and whitelist enforcement are not implemented here.

Review fixes included explicit accessible names for expiry controls, exact scoped grant-list assertions, expected SQL affected-row checks and regression tests for silently skipped writes, expanded Chrome lifecycle/pagination/session cleanup coverage, and an awaited disposable probe startup. Both EXP-04.04 and EXP-04.05 use branded Google Chrome rather than the bundled Chromium executable. Earlier failing CI runs are retained; the final tested source supersedes them.

## Hosted engineering checks

Both final CI runs passed Ubuntu 24.04, Windows 2025, import and consumers jobs. The verify jobs execute npm ci, npm run typecheck, npm run build, go mod verify, go mod tidy -diff, gofmt check, go vet ./..., go test -count=1 ./..., embedded executable build, native smoke and npm run test:browser (loopback and simulated LAN); Linux also executes go test -race -count=1 ./... and bash deploy/smoke.sh. Windows race and Docker are not required by the configured matrix. The import/consumer jobs execute EXP-04.03, EXP-04.04 and EXP-04.05.

Push CI EXP-04.05: 208.851 s; archive SHA-256 `c13bf79aea20dc7cc2ef4f5a5325aa957a47a1f9c41f68a77b62bb6e930a99bf`, [artifact](https://github.com/valuetodays/envshelf/actions/runs/49952564111/artifacts/17070687487). Chrome in native CI: Ubuntu 158.0.8127.88, Windows 159.0.8154.59; Docker lab 159.0.8154.107. The CI log explicitly confirms both native Chrome Access Token flows. These are hosted results, not a claim that this reviewer ran the native commands locally.

## Independent owner evidence

On 2026-12-17 the owner checked out the exact tested source on vm-peer1 and ran `./tools/exp-04.05/run.sh`. The owner supplied the terminal transcript and the original archive.

| Item | Observed value |
| --- | --- |
| Archive | exp405-6de5131eb48a48aca31c260ab873281c.tar.gz |
| SHA-256 | 49c85d271e1efd1920958b211ed3602815ff85ac8f246544b571688282bc60b3 |
| Start UTC | 2026-12-17T02:10:35.422Z |
| End UTC | 2026-12-17T02:15:12.856Z |
| Monotonic duration through cleanup | 277.434 s |
| Status | SUCCESS |
| Docker | 29.10.1 linux/amd64 |
| Python / Git | 3.12.3 / 2.43.0 |
| Go | 1.26.12 linux/amd64 |
| Lab Node / npm | 26.15.0 / 11.21.3 |
| Google Chrome | 159.0.8154.107 |
| Runtime image | sha256:aa1bc83a5f858652c138e0499409fb2c9082ddfd337354392b3c34d68cfef99c |
| Runtime reported image size | 38,964,309 bytes |

The reviewer opened the original uploaded archive, independently recomputed its outer SHA-256 and all four internal checksums (commands.log, manifest.json, report.md, result.json), and verified that the 20 command records in commands.log exactly match result.json. All 20 exit codes are zero. The log contains 77 top-level Go PASS records and no failing command. The manifest records the same source SHA, 34 fixture/dependency/spec file digests and the base images. The individual fixture hashes are manifest evidence, not an independently recomputed comparison of every remote file. No full esat_ credential matching the 48-character format was found in any archive member. The raw archive is retained by the owner, not added to Git.

The commands archive the clean tracked HEAD, build runtime/checks/lab stages, run Go version and the full verbose Go suite, run Node/npm version and real Chrome browser tests on both origins, execute the independent Node HTTP probe, and remove the three experiment image tags. Containers use --rm, --network=none, --cpus=2, --memory=4g and --shm-size=512m. The command log and source show no owner data mount, no existing container stop and no prune.

The probe reported credentialFormat, sha256VerifiedByGoSuite, oneTimeDisclosure, cookieOnlyManagement, overlappingRotation, noOpRevisionStable, explicitGrantClear, persistentMetadataAfterRestart and secretAbsentFromDatabaseAndLogs all true, with entropyBytes=32 and startupMs=[176.59,3.21]. These startup samples and image size are observations, not resource acceptance criteria.

## TOK evidence mapping

The following maps actual assertions inspected in the tested source to successful tests in the owner log and hosted CI. The main Go sources are backend/internal/httpapi/tokens_test.go, tokens_extra_test.go, backend/internal/tokens/service_test.go and openapi_test.go; Chrome assertions are in frontend/test/access-tokens.mjs, and the independent HTTP probe is tools/exp-04.05/probe.mjs. The test suite includes TestTokenLifecycleAndCascade, TestTokenExpiredLifecycleAndAtomicAudit, TestTokenCapacityAndPagination, TestTokenRowCapacity, TestTokenNameValidationAndCaseSensitivity, TestTokenOverlappingRotationAndCreatorIndependence, TestInactiveTokenCascadeAndConcurrentRevisionConflicts, TestTokenGrantAndCommitFailuresRollback, TestTokenInt64JSONPrecision, TestExpiryBoundaryUsesAuthorizationTransactionClock, TestEntropyFailureDoesNotPersistOrReturnCredential, TestDigestCollisionRetriesWithBoundedEntropyReads and TestTokenOpenAPIContractMatchesHandlers. All appeared as PASS in the owner log.

| ID | Criterion | Observed evidence |
| --- | --- | --- |
| TOK01 | Random format and SHA-256 storage | Credential prefix, length and decoded 32 bytes; independently computed full-credential SHA-256 equals the database BLOB. Entropy and collision tests also passed. |
| TOK02 | Plaintext once only | Create response, later list/detail exclusions, typed create audit, Chrome one-time dialog, clipboard feedback and storage/cleanup assertions; HTTP probe repeats retrieval exclusions. |
| TOK03 | Name uniqueness and validation | Case-sensitive distinct names, duplicate rejection, exact spelling, 128-code-point/512-byte name and malformed/invalid input checks. |
| TOK04 | Zero/multiple grants | Zero, one and multiple explicit grants, clear operation, duplicate/missing ID rejection and 1,000-grant bound; Chrome multi-grant and zero-grant workflows. |
| TOK05 | Expiry boundary and inactive edits | Injected clock exact expiry and rollback; expired status and rename-only API; Chrome 90/30-day and custom expiry, disabled inactive fields. |
| TOK06 | Irreversible revoke | Active and expired revoke, retained row, revision increment, repeated revoke rejection; Chrome revoked state and rename-only controls. |
| TOK07 | Inactive-only permanent deletion | Active delete rejection, inactive delete, retained delete audit and non-reused identity; Chrome confirmation and deletion. |
| TOK08 | Manual overlapping rotation | Two distinct credentials, revoke old while new remains active with grant; API probe repeats overlap. |
| TOK09 | Creator disable/delete independence | Second user's password change, logout, expired session, rename, disable and deletion; surviving token and original actor snapshot asserted. |
| TOK10 | Collection copy/move/delete and cascading grants | Rename/move preservation, no inherited copy grants, collection/folder cascade, once-per-token revision and audit, inactive expiry cascade. |
| TOK11 | Revision races including cascade | Concurrent stale writes, patch/delete race, final revision and grant count, audit count and rollback on cascade audit failure. |
| TOK12 | Session vs token isolation | Bearer-only management rejected, cookie-session API exercised, unexpected Authorization with session rejected; probe confirms Bearer-only 401. |
| TOK13 | Transaction and audit failure rollback | Injected entropy, collision, insert/grant/audit/commit failures and ignored SQL mutations; row/grant/revision/audit rollback checks. |
| TOK14 | Secret leakage scan | Go digest and audit assertions, Chrome storage and dialog cleanup, probe scans existing DB-directory files before/after restart and checks persistent-token logs, runner scans recorded synthetic markers in output artifacts; reviewer scanned uploaded archive for full credential pattern. |
| TOK15 | Capacity and pagination | 1,000 rows including inactive, 1,000 grants, oversized request rejection, ordered pages and filters, int64 JSON round-trip, frontend safe-integer rejection by source review, Chrome 101-row pagination. |

## Limitations and remaining gate

The LAN origin was simulated through the test proxy, not an independent production network deployment. On insecure HTTP LAN, clipboard success or explicit failure is accepted; successful actual clipboard read-back is required on loopback. The synthetic plaintext scans cover the observed database-directory files, selected log markers, typed audit and browser storage checks and archived evidence; they do not prove physical memory/clipboard erasure, all possible historical journal states or absence of every possible encoding of a credential/digest. The Google Chrome Stable installation is fetched during lab build; the actual version is recorded, but the individual Chrome package is not digest-pinned separately. The image bases and application dependencies are pinned. No production deployment or old data-volume changes were exercised. P04.08 owns formal resource measurements. These are stated evidence boundaries, not claims of exhaustive security proof.

Independent EXP-04.05 PASS is recorded. On 2026-12-17 the owner explicitly authorized the final P04.05 merge ("好，合并吧"). The closure changes are documentation-only and do not change the owner-tested runtime. PR #5 is authorized for merge; its GitHub record establishes the actual merge status and commit. P04.06 requires separate authorization.
