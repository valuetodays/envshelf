# Phase 04 — Verification and independent acceptance matrix

Status: P04.01–P04.07 are formally accepted at their respective increment gates. P04.02 closure evidence is in [the final parser report](phase-04-p04.02-report.md#final-technical-review-and-p0402-closure). P04.03 was owner-accepted on 2026-12-16 after implementation, engineering checks and independent owner EXP-04.03; see [P04.03 verification report](phase-04-p04.03-report.md) and [engineering kickoff](../tasks/p04.03-serializer-kickoff.md). P04.04 was owner-accepted on 2026-12-16 after technical review, hosted CI and owner-run independent EXP-04.04; PR #3 merged at `6836f10a54c290d73620971322e05d0f3c39087d`, and post-merge [main CI 49766102908](https://github.com/valuetodays/envshelf/actions/runs/49766102908) passed all four jobs. P04.05 was formally accepted on 2026-12-17; see [P04.05 verification report](phase-04-p04.05-report.md). P04.06 was formally accepted on 2026-12-17 after implementation, technical review, hosted push/PR CI (both 4/4), independent owner EXP-04.06 and post-merge main CI 49980480703 (4/4). PR #6 merged at `67692db85d239b52be34d673e60863df422517fc`; see [P04.06 verification report](phase-04-p04.06-report.md). P04.07 formally accepted on 2026-12-17: IP01–IP18 PASS, two hosted EXP-04.07 runs accepted by the owner in lieu of a duplicate manual experiment. PR #8 merged at `f1681654374216a8aae5d61a6f7a9314ef19a287`; post-merge main CI [50000080435](https://github.com/valuetodays/envshelf/actions/runs/50000080435) passed 4/4. Owner subsequently prioritized feature completion on 2026-12-17: defer dedicated P04.08 resource/benchmark work to Phase 07; retain functional/security regression and open AC04 obligations. Discuss Phase 05 scope before implementation. Phase 04 / AC04 remains open. [DB engineering evidence](phase-04-p04.01-report.md) records Schema 004; owner EXP-04.01 passed. Owner confirmed RES-04.06-08; this remains the delegated detailed evidence index. 120 specialist items plus RT01–07; cross-coverage is allowed, but every row must cite actual evidence and outcome. P04 steps are engineering increments, EXP-04.xx are owner experiments; EXP01–12 are export test IDs, not experiment IDs. Use independent expected results, retain commit/platform/fixture/test identifiers and actual output. Do not mark pass from test names or design alone.

## DB — P04.01

| ID | Required verification | Initial status |
| --- | --- | --- |
| DB01 | Fresh 004, all three security tables STRICT | Windows pass, report DB01 |
| DB02 | 003 upgrade to 004, all three security tables STRICT | Windows pass, report DB02 |
| DB03 | 002 cross-version upgrade | Windows pass, report DB03 |
| DB04 | 004 restart without duplicate migration | Windows pass, report DB04 |
| DB05 | Wrong key cannot trigger migration | Windows pass, report DB05 |
| DB06 | Injected migration failure atomic rollback | Windows pass, report DB06 |
| DB07 | Existing users and unexpired sessions preserved | Windows pass, report DB07 |
| DB08 | Collection IDs/revisions/variables preserved | Windows pass, report DB08 |
| DB09 | Existing encrypted envelopes byte-identical | Windows pass, report DB09 |
| DB10 | Historical audit records retained and correctly typed | Windows pass, report DB10 |
| DB11 | FK and unique constraints | Windows pass, report DB11 |
| DB12 | SQLite integrity_check | Windows pass, report DB12 |
| DB13 | Whitelist defaults disabled | Windows pass, report DB13 |
| DB14 | Missing/corrupt required settings fail startup | Windows pass, report DB14 |
| DB15 | Old program refuses newer schema | Windows pass, report DB15 |

## PAR — P04.02 (accepted and closed)

| ID | Required verification | Verified evidence |
| --- | --- | --- |
| PAR01 | UTF-8/BOM/invalid encoding and NUL | Windows CI PASS, Owner EXP-04.02 PASS, [evidence PAR01](phase-04-p04.02-report.md) |
| PAR02 | LF/CRLF/EOF and bare CR | Windows CI PASS, Owner EXP-04.02 PASS, [evidence PAR02](phase-04-p04.02-report.md) |
| PAR03 | Key grammar and length | Windows CI PASS, Owner EXP-04.02 PASS, [evidence PAR03](phase-04-p04.02-report.md) |
| PAR04 | Optional export prefix | Windows CI PASS, Owner EXP-04.02 PASS, [evidence PAR04](phase-04-p04.02-report.md) |
| PAR05 | ASCII vs Unicode whitespace | Windows CI PASS, Owner EXP-04.02 PASS, [evidence PAR05](phase-04-p04.02-report.md) |
| PAR06 | Empty/whitespace-only RHS and next record | Windows CI PASS, Owner EXP-04.02 PASS, [evidence PAR06](phase-04-p04.02-report.md) |
| PAR07 | Comments/hash boundaries | Windows CI PASS, Owner EXP-04.02 PASS, [evidence PAR07](phase-04-p04.02-report.md) |
| PAR08 | Single quotes literal backslash | Windows CI PASS, Owner EXP-04.02 PASS, [evidence PAR08](phase-04-p04.02-report.md) |
| PAR09 | Double quotes and allowed/unknown escapes | Windows CI PASS, Owner EXP-04.02 PASS, [evidence PAR09](phase-04-p04.02-report.md) |
| PAR10 | Multiline exact CR/LF/CRLF | Windows CI PASS, Owner EXP-04.02 PASS, [evidence PAR10](phase-04-p04.02-report.md) |
| PAR11 | Duplicate key including equal values | Windows CI PASS, Owner EXP-04.02 PASS, [evidence PAR11](phase-04-p04.02-report.md) |
| PAR12 | Malformed grammar and safe line diagnostics | Windows CI PASS, Owner EXP-04.02 PASS, [evidence PAR12](phase-04-p04.02-report.md) |
| PAR13 | No interpolation or execution | Windows CI PASS, Owner EXP-04.02 PASS, [evidence PAR13](phase-04-p04.02-report.md) |
| PAR14 | Input/value/count bounds | Windows CI PASS, Owner EXP-04.02 PASS, [evidence PAR14](phase-04-p04.02-report.md) |
| PAR15 | Error cap and safe recovery | Windows CI PASS, Owner EXP-04.02 PASS, [evidence PAR15](phase-04-p04.02-report.md) |
| PAR16 | Fuzz progress/termination/bounds | Windows [FuzzParse PASS](phase-04-p04.02-report.md#windows-fuzz-verification-par16), 30s, separate from EXP-04.02; final Ubuntu/Windows CI Run 49522115629 passed |

### P04.02 final acceptance

P04.02 was formally accepted and closed on 2026-12-15. The reviewed implementation is `11e41f451d6892ed84f465970d675f901de07c24`. PAR01–PAR15 passed Windows automated tests and the owner's independent Ubuntu Docker fixed-fixture experiment; PAR16 passed the separate 30-second Windows FuzzParse run. Final hosted CI [Run 49522115629](https://github.com/valuetodays/envshelf/actions/runs/49522115629) passed Ubuntu 24.04 and Windows 2025 on documentation-closure commit `fea5b0f488672ceca05c67e7bc39cf72107db318`; Linux race detection and Docker build/recreation passed on Ubuntu. This closes P04.02 only. Phase 04 and gate AC04 remain open. The owner subsequently authorized P04.03 on 2026-12-16; implementation follows [the P04.03 kickoff](../tasks/p04.03-serializer-kickoff.md).

## SER — P04.03

| ID | Required verification | Initial status |
| --- | --- | --- |
| SER01 | UTF-8/no BOM/LF | [Engineering PASS — TestSerializeBytes](phase-04-p04.03-report.md#automated-evidence); [Owner EXP-04.03 PASS](phase-04-p04.03-report.md); Owner accepted 2026-12-16 |
| SER02 | ASCII sorting/determinism | [Engineering PASS — TestSerializeBytes](phase-04-p04.03-report.md#automated-evidence); [Owner EXP-04.03 PASS](phase-04-p04.03-report.md); Owner accepted 2026-12-16 |
| SER03 | Empty map/value | [Engineering PASS — TestSerializeBytes](phase-04-p04.03-report.md#automated-evidence); [Owner EXP-04.03 PASS](phase-04-p04.03-report.md); Owner accepted 2026-12-16 |
| SER04 | Unquoted candidate | [Engineering PASS — TestSerializeBytes](phase-04-p04.03-report.md#automated-evidence); [Owner EXP-04.03 PASS](phase-04-p04.03-report.md); Owner accepted 2026-12-16 |
| SER05 | Single-quoted candidate | [Engineering PASS — TestSerializeBytes](phase-04-p04.03-report.md#automated-evidence); [Owner EXP-04.03 PASS](phase-04-p04.03-report.md); Owner accepted 2026-12-16 |
| SER06 | Double-quoted candidate | [Engineering PASS — TestSerializeBytes](phase-04-p04.03-report.md#automated-evidence); [Owner EXP-04.03 PASS](phase-04-p04.03-report.md); Owner accepted 2026-12-16 |
| SER07 | Whitespace/Unicode boundaries | [Engineering PASS — TestSerializeBoundaries](phase-04-p04.03-report.md#automated-evidence); [Owner EXP-04.03 PASS](phase-04-p04.03-report.md); Owner accepted 2026-12-16 |
| SER08 | Hash/dollar/backslash combinations | [Engineering PASS — TestSerializeBytes](phase-04-p04.03-report.md#automated-evidence); [Owner EXP-04.03 PASS](phase-04-p04.03-report.md); Owner accepted 2026-12-16 |
| SER09 | Multiline and adjacent record integrity | [Engineering PASS — TestSerializeBytes](phase-04-p04.03-report.md#automated-evidence); [Owner EXP-04.03 PASS](phase-04-p04.03-report.md); Owner accepted 2026-12-16 |
| SER10 | Incompatible key | [Engineering PASS — TestSerializeReject](phase-04-p04.03-report.md#automated-evidence); [Owner EXP-04.03 PASS](phase-04-p04.03-report.md); Owner accepted 2026-12-16 |
| SER11 | Incompatible value | [Engineering PASS — TestSerializeReject](phase-04-p04.03-report.md#automated-evidence); [Owner EXP-04.03 PASS](phase-04-p04.03-report.md); Owner accepted 2026-12-16 |
| SER12 | Whole rejection and safe all-key diagnostics | [Engineering PASS — TestSerializeReject](phase-04-p04.03-report.md#automated-evidence); [Owner EXP-04.03 PASS](phase-04-p04.03-report.md); Owner accepted 2026-12-16 |
| SER13 | Maximum capacity | [Engineering PASS — TestSerializeCapacity](phase-04-p04.03-report.md#automated-evidence); [Owner EXP-04.03 PASS](phase-04-p04.03-report.md); Owner accepted 2026-12-16 |
| SER14 | All six real pinned consumers | [Engineering PASS — CON01–06](phase-04-p04.03-report.md#consumer-evidence); [Owner EXP-04.03 PASS](phase-04-p04.03-report.md); Owner accepted 2026-12-16 |
| SER15 | Exact parser/serializer round-trip | [Engineering PASS — checkExport](phase-04-p04.03-report.md#automated-evidence); [Owner EXP-04.03 PASS](phase-04-p04.03-report.md); Owner accepted 2026-12-16 |
| SER16 | Fuzz deterministic output and round-trip | [Engineering PASS — FuzzSerialize](phase-04-p04.03-report.md#automated-evidence); [Owner EXP-04.03 PASS](phase-04-p04.03-report.md); Owner accepted 2026-12-16 |

## API — P04.04

**Owner accepted — 2026-12-16.**

Implementation, technical review, hosted CI and owner-run independent [EXP-04.04](phase-04-p04.04-report.md#owner-run-independent-exp-0404) passed. PR #3 merged at `6836f10a54c290d73620971322e05d0f3c39087d`; post-merge [main CI 49766102908](https://github.com/valuetodays/envshelf/actions/runs/49766102908) passed all four jobs. The [P04.04 report](phase-04-p04.04-report.md) records archive checksum, runtime versions, commands and measured results. P04.04 is closed; this does not close Phase 04 / AC04.

| ID | Required verification | Initial status |
| --- | --- | --- |
| API01 | OpenAPI and strict fields | [Pass · OpenAPI and Strict](phase-04-p04.04-report.md#api-evidence) |
| API02 | Invalid UTF-8/JSON Unicode | [Pass · Strict](phase-04-p04.04-report.md#api-evidence) |
| API03 | HTTP and decoded input limits | [Pass · Strict and Linux probe](phase-04-p04.04-report.md#api-evidence) |
| API04 | Preview signature tampering | [Pass · PreviewKeys](phase-04-p04.04-report.md#api-evidence) |
| API05 | Expiry exact boundary and transaction recheck | [Pass · PreviewKeys and Admission](phase-04-p04.04-report.md#api-evidence) |
| API06 | Cross-user/session binding | [Pass · BindingRace](phase-04-p04.04-report.md#api-evidence) |
| API07 | Cross-target/mode binding | [Pass · Differential and BindingRace](phase-04-p04.04-report.md#api-evidence) |
| API08 | Exact original byte changes | [Pass · BindingRace](phase-04-p04.04-report.md#api-evidence) |
| API09 | Restart invalidation | [Pass · BindingRace and Chrome restart](phase-04-p04.04-report.md#api-evidence) |
| API10 | Two shared import slots and 503 | [Pass · Serve](phase-04-p04.04-report.md#api-evidence) |
| API11 | Cancel and slot release | [Pass · Serve and Admission](phase-04-p04.04-report.md#api-evidence) |
| API12 | Real timeout and rollback | [Pass · KeepAliveBudgets, Serve and Admission](phase-04-p04.04-report.md#api-evidence) |
| API13 | Secret-free error responses | [Pass · Strict and Faults](phase-04-p04.04-report.md#api-evidence) |
| API14 | Maximum capacity and peak memory | [Pass · RoundTripLimits and Linux probe](phase-04-p04.04-report.md#api-evidence) |

## TOK — P04.05 (engineering and owner EXP PASS; formally accepted 2026-12-17)

Owner-run EXP-04.05 passed on 2026-12-17 at `c4e3848d061689d8fa724661533ae162be6fbab9`. Both hosted CI runs passed 4/4. See the [verification report](phase-04-p04.05-report.md#tok-evidence-mapping) for inspected assertions, actual execution and coverage limitations. The owner formally accepted P04.05 and authorized PR #5 merge on 2026-12-17.

| ID | Required verification | Evidence status |
| --- | --- | --- |
| TOK01 | Random format and SHA-256 storage | [Executed evidence recorded](phase-04-p04.05-report.md#tok-evidence-mapping) |
| TOK02 | Plaintext once only | [Executed evidence recorded](phase-04-p04.05-report.md#tok-evidence-mapping) |
| TOK03 | Name uniqueness and validation | [Executed evidence recorded](phase-04-p04.05-report.md#tok-evidence-mapping) |
| TOK04 | Zero/multiple grants | [Executed evidence recorded](phase-04-p04.05-report.md#tok-evidence-mapping) |
| TOK05 | Expiry boundary and inactive edits | [Executed evidence recorded](phase-04-p04.05-report.md#tok-evidence-mapping) |
| TOK06 | Irreversible revoke | [Executed evidence recorded](phase-04-p04.05-report.md#tok-evidence-mapping) |
| TOK07 | Inactive-only permanent deletion | [Executed evidence recorded](phase-04-p04.05-report.md#tok-evidence-mapping) |
| TOK08 | Manual overlapping rotation | [Executed evidence recorded](phase-04-p04.05-report.md#tok-evidence-mapping) |
| TOK09 | Creator disable/delete independence | [Executed evidence recorded](phase-04-p04.05-report.md#tok-evidence-mapping) |
| TOK10 | Collection copy/move/delete and cascading grants | [Executed evidence recorded](phase-04-p04.05-report.md#tok-evidence-mapping) |
| TOK11 | Revision races including cascade | [Executed evidence recorded](phase-04-p04.05-report.md#tok-evidence-mapping) |
| TOK12 | Session vs token isolation | [Executed evidence recorded](phase-04-p04.05-report.md#tok-evidence-mapping) |
| TOK13 | Transaction and audit failure rollback | [Executed evidence recorded](phase-04-p04.05-report.md#tok-evidence-mapping) |
| TOK14 | Secret leakage scan | [Executed evidence recorded](phase-04-p04.05-report.md#tok-evidence-mapping) |
| TOK15 | Capacity and pagination | [Executed evidence recorded](phase-04-p04.05-report.md#tok-evidence-mapping) |

## IP — P04.07

Implementation and test code are committed in Draft PR #8. [Engineering verification record](phase-04-p04.07-report.md) maps planned assertions to criteria; rows remain pending until actual evidence is reviewed.

| ID | Required verification | Initial status |
| --- | --- | --- |
| IP01 | Disabled default/upgrade | [PASS · TestSecurityUpgrade, TestSecuritySchema, TestInvalidSettings, TestEnabledWhitelistPersists, TestIPWhitelistLifecycle](phase-04-p04.07-report.md#final-acceptance-2026-12-17) |
| IP02 | Web switch and rule management | [PASS · Actual Chrome webSettings, zeroPrefixWarning, revisionConflictAndRefresh](phase-04-p04.07-report.md#final-acceptance-2026-12-17) |
| IP03 | IPv4/IPv6/CIDR | [PASS · TestCanonicalRules, TestIPWhitelistLifecycle, real direct IPv4/IPv6](phase-04-p04.07-report.md#final-acceptance-2026-12-17) |
| IP04 | Canonicalization and duplicate rules | [PASS · TestCanonicalRules, TestInvalidRules, TestRuleLimits](phase-04-p04.07-report.md#final-acceptance-2026-12-17) |
| IP05 | Untrusted spoofed headers | [PASS · TestResolveClient, actual direct and Nginx spoofRejected](phase-04-p04.07-report.md#final-acceptance-2026-12-17) |
| IP06 | Real Nginx trusted proxy | [PASS · Real Nginx 1.28.0, nginx and spoofRejected](phase-04-p04.07-report.md#final-acceptance-2026-12-17) |
| IP07 | Trusted missing/malformed/repeated header | [PASS · TestResolveClient, invalidTrustedHeaderRejected, disabledStillValidatesTrustedHeader](phase-04-p04.07-report.md#final-acceptance-2026-12-17) |
| IP08 | All HTTP routes including health | [PASS · TestIPWhitelistLifecycle, allPathsDenied](phase-04-p04.07-report.md#final-acceptance-2026-12-17) |
| IP09 | Combined Bearer and whitelist | [PASS · TestIPWhitelistLifecycle, validBearerGated](phase-04-p04.07-report.md#final-acceptance-2026-12-17) |
| IP10 | Self-lockout prevention | [PASS · TestIPWhitelistLifecycle, selfLockoutRejected](phase-04-p04.07-report.md#final-acceptance-2026-12-17) |
| IP11 | Immediate effect and persistence | [PASS · TestIPWhitelistLifecycle, TestEnabledWhitelistPersists, restartPersistence](phase-04-p04.07-report.md#final-acceptance-2026-12-17) |
| IP12 | Revision conflict | [PASS · TestIPWhitelistConcurrentRevisions, revisionConflictAndRefresh, noOpRevision](phase-04-p04.07-report.md#final-acceptance-2026-12-17) |
| IP13 | DB/audit rollback | [PASS · TestIPWhitelistRollbackAndCapacity, TestIPWhitelistCommitFailure](phase-04-p04.07-report.md#final-acceptance-2026-12-17) |
| IP14 | Offline recovery preserves list | [PASS · TestWhitelistRecovery, offlineRecoveryPreservedRules](phase-04-p04.07-report.md#final-acceptance-2026-12-17) |
| IP15 | Wrong key cannot recover | [PASS · TestWhitelistRecovery, wrongKeyRecoveryRejected](phase-04-p04.07-report.md#final-acceptance-2026-12-17) |
| IP16 | Concurrent admission and snapshot publication | [PASS · TestIPWhitelistPublication, TestIPWhitelistConcurrentRevisions, TestIPWhitelistAdmissionDoesNotUseDatabase, Linux race](phase-04-p04.07-report.md#final-acceptance-2026-12-17) |
| IP17 | Maximum rules and resource use | [PASS · TestRuleLimits, TestIPWhitelistRollbackAndCapacity, 1000-rule benchmark](phase-04-p04.07-report.md#final-acceptance-2026-12-17) |
| IP18 | Effective source IP audit | [PASS · TestIPWhitelistTrustedProxyAndAudit, audit regression, secretAbsentFromDatabaseAndLogs](phase-04-p04.07-report.md#final-acceptance-2026-12-17) |

## IMP — P04.04

Owner-run independent EXP-04.04: PASS on 2026-12-16. P04.04 is formally accepted and merged; post-merge main CI 49766102908 passed all four jobs. This is the integrated independent run for the increment; the individual API/IMP rows below retain their linked engineering test evidence.

| ID | Required verification | Initial status |
| --- | --- | --- |
| IMP01 | Preview no business writes | [Pass · Differential](phase-04-p04.04-report.md#imp-evidence) |
| IMP02 | Merge Overwrite | [Pass · Plan and Differential](phase-04-p04.04-report.md#imp-evidence) |
| IMP03 | Merge Skip | [Pass · Plan and Differential](phase-04-p04.04-report.md#imp-evidence) |
| IMP04 | Replace All | [Pass · Plan and Chrome](phase-04-p04.04-report.md#imp-evidence) |
| IMP05 | Empty input and clear collection | [Pass · Differential](phase-04-p04.04-report.md#imp-evidence) |
| IMP06 | Existing ID/remark/creation preserved | [Pass · Differential](phase-04-p04.04-report.md#imp-evidence) |
| IMP07 | Unchanged ciphertext preserved | [Pass · Differential](phase-04-p04.04-report.md#imp-evidence) |
| IMP08 | Exactly one revision bump | [Pass · Differential and BindingRace](phase-04-p04.04-report.md#imp-evidence) |
| IMP09 | No-op unchanged revision/time | [Pass · Differential](phase-04-p04.04-report.md#imp-evidence) |
| IMP10 | Concurrent stale preview rejection | [Pass · BindingRace](phase-04-p04.04-report.md#imp-evidence) |
| IMP11 | Final capacity accounting | [Pass · RoundTripLimits](phase-04-p04.04-report.md#imp-evidence) |
| IMP12 | Encryption/DB/audit fault rollback | [Pass · SealRollback and Faults](phase-04-p04.04-report.md#imp-evidence) |
| IMP13 | Replay and unknown response outcome | [Pass · Differential and Chrome](phase-04-p04.04-report.md#imp-evidence) |
| IMP14 | Browser invalidation and secret cleanup | [Pass · Chrome import suite](phase-04-p04.04-report.md#imp-evidence) |

## EXP — P04.06

| ID | Required verification | Initial status |
| --- | --- | --- |
| EXP01 | Session export | [PASS · owner HTTP probe and Go credential/byte test](phase-04-p04.06-report.md#p0406-evidence-mapping) |
| EXP02 | Bearer export | [PASS · owner HTTP probe and Go credential/byte test](phase-04-p04.06-report.md#p0406-evidence-mapping) |
| EXP03 | Mixed credentials rejected | [PASS · owner HTTP probe and Go ambiguity tests](phase-04-p04.06-report.md#p0406-evidence-mapping) |
| EXP04 | Ungrant/missing target isolation | [PASS · owner probe and Go route isolation tests](phase-04-p04.06-report.md#p0406-evidence-mapping) |
| EXP05 | Expired/revoked token denied | [PASS · Go expiry/revocation tests and owner probe](phase-04-p04.06-report.md#p0406-evidence-mapping) |
| EXP06 | All incompatible safe items | [PASS · safe multi-item diagnostics and unchanged data](phase-04-p04.06-report.md#p0406-evidence-mapping) |
| EXP07 | Decrypt/audit failure no secret response | [PASS · decryption, audit and commit fault injection](phase-04-p04.06-report.md#p0406-evidence-mapping) |
| EXP08 | Empty collection 200 zero bytes | [PASS · owner HTTP probe and Go test](phase-04-p04.06-report.md#p0406-evidence-mapping) |
| EXP09 | Download/Copy All/API equal bytes | [PASS · real Chrome download/API/clipboard checks](phase-04-p04.06-report.md#p0406-evidence-mapping) |
| EXP10 | Headers/no-store | [PASS · exact success/error headers and cache policy](phase-04-p04.06-report.md#p0406-evidence-mapping) |
| EXP11 | Safe curl replacement on success only | [PASS · real curl success/failure/truncation cases](phase-04-p04.06-report.md#p0406-evidence-mapping) |
| EXP12 | Concurrent grant change and export consistency | [PASS · TestExportGrantChangeRace](phase-04-p04.06-report.md#p0406-evidence-mapping) |

## RT — Cross-module round-trip

| ID | Requirement | Initial status |
| --- | --- | --- |
| RT01 | Exact key set on re-import into separate collection | [PASS · 1,000-variable integrated import/export comparison](phase-04-p04.06-report.md#round-trip-evidence) |
| RT02 | Exact UTF-8 value bytes | [PASS · exact UTF-8 output and byte comparisons](phase-04-p04.06-report.md#round-trip-evidence) |
| RT03 | Re-export identical bytes and SHA-256 | [PASS · identical bytes and matching SHA-256](phase-04-p04.06-report.md#round-trip-evidence) |
| RT04 | Maximum capacity collection round-trip | [PASS · 1,000 variables and large values](phase-04-p04.06-report.md#round-trip-evidence) |
| RT05 | Empty collection round-trip | [PASS · zero-byte export and zero-row re-import](phase-04-p04.06-report.md#round-trip-evidence) |
| RT06 | Download, Copy All, API content agrees | [PASS · real Chrome download/API and loopback clipboard read-back](phase-04-p04.06-report.md#round-trip-evidence) |
| RT07 | Incompatible map rejects whole output, no partial file/clipboard/data change | [PASS · 422 rejection, clipboard sentinel, curl file and data preservation](phase-04-p04.06-report.md#round-trip-evidence) |

## Independent experiments

| Experiment | Owner verification and evidence |
| --- | --- |
| EXP-04.01 | Passed on vm-peer1, see [owner evidence](phase-04-p04.01-report.md). Database upgrade on independent stopped-source volume copy; before/after safe SQL snapshots, key verification, schema/integrity, user/session and ciphertext comparisons. Fresh/002/003 engineering fixtures, actual source upgrade evidence. |
| EXP-04.02 | [Owner Verified / PASS](phase-04-p04.02-report.md#owner-run-exp-0402) on 2026-12-15, Ubuntu VM x86_64 / Docker linux/amd64, pinned Go 1.26.12 Alpine image, network disabled and read-only repository mount. PAR01–PAR15 fixed fixtures passed (0.079s, exit 0); exact HEAD, image digest, command and environment are recorded in the report. PAR16 is separate Windows FuzzParse evidence. P04.02 final acceptance is recorded in the report. |
| EXP-04.03 | Owner-run PASS and formal acceptance on 2026-12-16; see [P04.03 report](phase-04-p04.03-report.md#owner-run-independent-exp-0403). Actual pinned six consumers, accepted/rejected corpus, limits, SHA-256, deterministic output and re-import. |
| EXP-04.04 | Owner-run PASS on 2026-12-16 at source `19b1e050dabcfdcfe05b6bc5b6a85bc175e6df2e`; archive `exp404-0e6acebb7e9743af8a42e853477440c6.tar.gz`, SHA-256 `07e7da81ef1b103b92f996d56169d0f57f61ff76d3f456c171a369afac6a87b4`. P04.04 formally accepted and merged; main CI 49766102908 passed 4/4. |
| EXP-04.05 | Owner-run PASS on 2026-12-17 at source `c4e3848d061689d8fa724661533ae162be6fbab9`; 20/20 commands, 77 Go PASS records, 277.434 s; outer and four inner SHA-256 checks verified. Hosted push/PR CI 49952564111 and 49952570984 both passed 4/4. See [P04.05 report](phase-04-p04.05-report.md). |
| EXP-04.06 | Owner-run PASS on 2026-12-17 at source `0125c1a`; 20/20 commands, 83 Go PASS records, 200.046 s; outer and four inner SHA-256 checks verified. Hosted push/PR CI both passed 4/4. PR #6 merged at `67692db`; post-merge main CI 49980480703 passed 4/4. See [P04.06 report](phase-04-p04.06-report.md). |
| EXP-04.07 | Runtime Web policy, actual direct and Nginx paths, spoof/missing header checks, IPv4/IPv6 where available, health probe, lockout guard, restart and offline recovery with original key. Document platform limits. |
| EXP-04.08 | Same-host Phase 03 vs 04 image/RSS/CPU/startup, maximum import/export, two concurrent legal inputs, rejection, 1000 rules and SQLite/audit size. Record repeated samples and owner judgment. |
| EXP-04.09 | Review all 127 rows, regression/CI, independent reports, unresolved limitations and owner closure. |


EXP-04.07: owner accepted the two hosted isolated SUCCESS runs in lieu of duplicate manual execution; [final evidence](phase-04-p04.07-report.md#final-acceptance-2026-12-17). This exception applies to EXP-04.07 only; actual deployment network configuration was not tested.

## Gate AC04

All 120 specialist items and RT01–07 have corresponding passing evidence or an explicitly owner-approved limitation (no waiver of security, atomicity or lossless export guarantees). Prior Phase 01–03 regressions pass; actual six-consumer compatibility verified; Ubuntu/Windows CI and Docker upgrade/restart pass, actual browser/curl verified, resource results accepted by owner. Record skipped or unsupported platform cases without claiming pass. Formal report in Git with exact tested SHA, commands, artifacts, and independent owner confirmation required before Phase 05. No acceptance inferred from implementation or this matrix.

Owner scheduling clarification (2026-12-17): dedicated EXP-04.08 resource work deferred to Phase 07. EXP-04.08 and unresolved EXP-04.09/AC04 obligations remain open; no new PASS is claimed. The timing requirement 'before Phase 05' above is superseded only for the deferred resource gate by the [owner-approved feature-first sequence](../product/03-product-decisions.md#2026-12-17--feature-first-sequencing-and-provisional-resource-targets). Other requirements remain unchanged.
