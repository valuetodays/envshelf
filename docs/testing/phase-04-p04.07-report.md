# P04.07 — Global runtime IP whitelist engineering verification record

## Gate status

Owner authorized P04.07 on 2026-12-17. P04.07 formally accepted on 2026-12-17: IP01–IP18 PASS, two hosted EXP-04.07 runs accepted by the owner in lieu of a duplicate manual experiment. PR #8 merged at `f1681654374216a8aae5d61a6f7a9314ef19a287`; post-merge main CI [50000080435](https://github.com/valuetodays/envshelf/actions/runs/50000080435) passed 4/4. Owner subsequently prioritized feature completion on 2026-12-17: defer dedicated P04.08 resource/benchmark work to Phase 07; retain functional/security regression and open AC04 obligations. Discuss Phase 05 scope before implementation. No production deployment.

## Implementation

- Canonical network parser and single-hop trusted proxy resolver in backend/internal/ippolicy; startup proxy configuration in config.Load.
- Immutable in-memory policy, all-path admission and transaction/audit/snapshot publication in backend/internal/httpapi/ip_whitelist.go. Startup loads validated policy before listener; normal admission does not query SQLite.
- Session-only settings GET/PUT, strict bounded request validation, revision, canonical duplicates, self-lockout protection, no-op and rollback semantics.
- Effective client IP audit propagation for account, core, import, token, export and policy operations. Offline command validates existing key/schema/rules, disables only the switch, preserves entries and commits operator audit.
- Settings -> Security, current client address, editable rules, /0 warning, explicit save and stale revision refresh; OpenAPI and deployment/recovery guidance.
- Migrations 001–004 are unchanged. Stopped-service recovery is an operator precondition; the application does not implement a cross-process service lock.

## Evidence plan (not yet final results)

| Item | Assertion or experiment |
| --- | --- |
| IP01 | TestSecuritySchema, TestEnabledWhitelistPersists, TestInvalidSettings, TestIPWhitelistLifecycle |
| IP02 | EXP-04.07 actual Chrome editing, save, remove and refresh |
| IP03–IP04 | TestCanonicalRules, TestInvalidRules, TestRuleLimits; actual direct IPv6 when available |
| IP05 | TestResolveClient, TestIPWhitelistTrustedProxyAndAudit, real Nginx/direct spoof attempts |
| IP06 | EXP-04.07 actual pinned Nginx with distinct TCP peer and overwritten X-Real-IP |
| IP07 | TestResolveClient and trusted peer missing, malformed and repeated-header rejection in the probe |
| IP08–IP09 | TestIPWhitelistLifecycle and actual direct/proxy valid Bearer and all-path gating |
| IP10–IP12 | TestIPWhitelistLifecycle, concurrent revision tests, actual Web self-lockout/restart/conflict |
| IP13 | TestIPWhitelistRollbackAndCapacity, TestIPWhitelistCommitFailure |
| IP14–IP15 | TestWhitelistRecovery and actual offline original/wrong-key CLI after stopped service |
| IP16 | TestIPWhitelistPublication, TestIPWhitelistConcurrentRevisions, TestIPWhitelistAdmissionDoesNotUseDatabase, hosted race |
| IP17 | TestRuleLimits, TestIPWhitelistRollbackAndCapacity, BenchmarkMatch1000Rules; record observations, no resource threshold |
| IP18 | TestIPWhitelistTrustedProxyAndAudit, prior token/export/core audit regression, same effective IP propagation |

The table identifies planned assertions and files, not observed PASS results. Record actual tested source, CI run/job outcomes, resource observations, browser/Nginx versions, probe JSON and independent archive checksums before closure.

Hosted CI on intermediate source `718dcc6577c5b9354188b91a28a662e749dd4ef6` passed Ubuntu, Windows and Import jobs on run 49985093183. On intermediate source `c23098a3c6c88886d4daf22b806ea8ddcd1e63e1`, Windows and Import passed on run 49985359582; that source adds Go policy tests. These do not prove the later real Nginx/Chrome experiment or final source passed. Earlier intermediate Go-format failures were investigated and the import ordering fixed; final verification remains open.

## Verification checkpoint — 2026-12-17

On PR CI [49986328407](https://github.com/valuetodays/envshelf/actions/runs/49986328407) (head `cac9f118bae549861b1a81b6a472c904f9a6d11c`), Ubuntu, Windows and Import jobs passed, including Go test, Linux race, browser regression and Docker smoke. The Consumers job was still running at review time.

Earlier PR CI [49985926559](https://github.com/valuetodays/envshelf/actions/runs/49985926559) (head `fb40094a91c16a0bd7fd88ffef6c006a7526b84a`; tested merge source `4d2be401a1175ec897da1c5fe2b88ca0625b850f`) failed EXP-04.07 after 82.465 s. Downloaded [artifact 17084024405](https://github.com/valuetodays/envshelf/actions/runs/49985926559/artifacts/17084024405): result.json shows the complete isolated Go suite and Nginx/Chrome probe command each exited 0; Nginx 1.28.0 and Chrome 159.0.8154.107 were recorded. Overall status FAILED with JSONDecodeError, not a valid pass. The result prefix "IP407 " is six characters, but the runner removed seven, losing the opening JSON brace. Replace the fixed offset with removeprefix("IP407 "). The new source must rerun the full experiment and produce a valid probe record; do not infer acceptance from probe exit alone. Cleanup commands all exited 0. Archive SHA-256: `5955e2ab0493d62c6a93665e77f76b2fd49011833f9f1081914bbaf599107e97`.

## Independent experiment

From the exact reviewed clean source run:

```sh
./tools/exp-04.07/run.sh
```

No production data or credentials are used. Evidence archive and its SHA-256 are emitted. The experiment uses a disconnected network namespace shared by a lab container and a real pinned Nginx container, with distinct loopback TCP source addresses. IPv6 availability is explicitly reported. This proves that topology only, not the operator's deployment NAT or real_ip configuration. Resource acceptance remains P04.08. Do not request owner execution until engineering checks pass and technical review is complete.

Historical checkpoint only; superseded by the final evidence below.

## Final acceptance 2026-12-17

The owner accepted the two hosted isolated experiments instead of repeating the experiment manually and authorized merge and P04.08. [Detailed verification comment](https://github.com/valuetodays/envshelf/pull/8#issuecomment-7798413940). Reviewed head `2eb4f8af38a645f75470eb2360b388acda39a50d` and tested PR merge preview `a7e8cc2ba00f816239b20fcbb521855cc574eb2f` have the same tree `0ac980a94c23d4987e96abdf98a5bd37a564879f` as actual merged main `f1681654374216a8aae5d61a6f7a9314ef19a287`. Push [49987324571](https://github.com/valuetodays/envshelf/actions/runs/49987324571) and PR [49987329775](https://github.com/valuetodays/envshelf/actions/runs/49987329775) both 4/4 PASS. Post-merge [main CI 50000080435](https://github.com/valuetodays/envshelf/actions/runs/50000080435) passed all four jobs.

| Evidence | Push | PR |
| --- | --- | --- |
| Archive | [17085727269](https://github.com/valuetodays/envshelf/actions/runs/49987324571/artifacts/17085727269) | [17086327460](https://github.com/valuetodays/envshelf/actions/runs/49987329775/artifacts/17086327460) |
| UTC start | 06:02:09.063 | 06:03:10.431 |
| UTC end | 06:04:02.995 | 06:05:27.386 |
| Duration | 113.933 s | 136.955 s |
| Commands | 27/27 | 27/27 |
| Go top-level PASS | 97 | 97 |
| Probe boolean assertions | 17/17 | 17/17 |
| Result | SUCCESS | SUCCESS |

Inner tar.gz SHA-256 (push): `a1f96f8227a77a7380cd0063277dbdf327e57669b51cee252fa04dea8c81de49`. PR: `0d2f2223092cce0603d66bddc74bda76ab75ca53a72f5374f36a1ef61035fe57`. Both ZIP, inner archive and all internal checksums were verified in the preceding review. Linux amd64, Docker 29.10.1, Go 1.26.12, Nginx 1.28.0 and Chrome 159.0.8154.107. Both real IPv6 checks passed. Runtime image 25,103,306 bytes. Cleanup succeeded. See linked CI and artifacts for commands and fixture hashes.

| Criterion | Observed PASS evidence |
| --- | --- |
| IP01 | TestSecurityUpgrade, TestSecuritySchema, TestInvalidSettings, TestEnabledWhitelistPersists, TestIPWhitelistLifecycle |
| IP02 | Actual Chrome webSettings, zeroPrefixWarning, revisionConflictAndRefresh |
| IP03 | TestCanonicalRules, TestIPWhitelistLifecycle, real direct IPv4/IPv6 |
| IP04 | TestCanonicalRules, TestInvalidRules, TestRuleLimits |
| IP05 | TestResolveClient, actual direct and Nginx spoofRejected |
| IP06 | Real Nginx 1.28.0, nginx and spoofRejected |
| IP07 | TestResolveClient, invalidTrustedHeaderRejected, disabledStillValidatesTrustedHeader |
| IP08 | TestIPWhitelistLifecycle, allPathsDenied |
| IP09 | TestIPWhitelistLifecycle, validBearerGated |
| IP10 | TestIPWhitelistLifecycle, selfLockoutRejected |
| IP11 | TestIPWhitelistLifecycle, TestEnabledWhitelistPersists, restartPersistence |
| IP12 | TestIPWhitelistConcurrentRevisions, revisionConflictAndRefresh, noOpRevision |
| IP13 | TestIPWhitelistRollbackAndCapacity, TestIPWhitelistCommitFailure |
| IP14 | TestWhitelistRecovery, offlineRecoveryPreservedRules |
| IP15 | TestWhitelistRecovery, wrongKeyRecoveryRejected |
| IP16 | TestIPWhitelistPublication, TestIPWhitelistConcurrentRevisions, TestIPWhitelistAdmissionDoesNotUseDatabase, Linux race |
| IP17 | TestRuleLimits, TestIPWhitelistRollbackAndCapacity, 1000-rule benchmark |
| IP18 | TestIPWhitelistTrustedProxyAndAudit, audit regression, secretAbsentFromDatabaseAndLogs |

1000-rule microbenchmark: hit 2464–4749 ns/op, miss 3050–5990 ns/op; 0 B/op and 0 allocs/op in the observations. Not full HTTP throughput or resource acceptance. P04.07 closed on cumulative evidence. No claim of owner VM NAT, real deployment proxy/health routing or production deployment; stopped-instance recovery remains an operator precondition. P04.08 resource work is deferred to Phase 07 by owner decision; AC04 remains open.
