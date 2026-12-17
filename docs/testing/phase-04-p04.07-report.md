# P04.07 — Global runtime IP whitelist engineering verification record

## Gate status

Owner authorized P04.07 on 2026-12-17. PR #7 (formal P04.06 acceptance) merged at `fb73065f0c89df81c5ef19c349fbbf914fd3555b`. Post-merge main CI 49983222958 passed. [Draft PR #8](https://github.com/valuetodays/envshelf/pull/8) contains the P04.07 implementation, automated tests and disposable EXP-04.07 runner. Implementation has not been merged. Latest engineering CI, technical review, independent owner verification and formal acceptance remain pending. No P04.08 work or production deployment.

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

Status: implementation submitted, verification pending. Do not mark any IP01–IP18 or EXP-04.07 row passed from this record alone.
