# P04.06 — Collection export verification report

## Gate status

Implementation, technical review, hosted CI and independent owner-run EXP-04.06 passed on the exact tested source below. **The owner formally accepted P04.06 on 2026-12-17.** PR #6 was merged into `main` at `67692db85d239b52be34d673e60863df422517fc`; post-merge [main CI 49980480703](https://github.com/valuetodays/envshelf/actions/runs/49980480703) passed all four jobs. P04.07 and P04.08 remain unauthorized; Phase 04 / AC04 remains open.

- Tested source: `0125c1ab3e06d156fad2ab5bfcbd66c54477873b`.
- Main baseline: `b0601bb584cdb9ba82da03f65fd1135233bdf886`.
- Push CI [49972052979](https://github.com/valuetodays/envshelf/actions/runs/49972052979) and PR CI [49972061365](https://github.com/valuetodays/envshelf/actions/runs/49972061365): both completed successfully, all four jobs passed (Ubuntu 24.04, Windows 2025, import and consumers).
- PR #6 merged at `67692db85d239b52be34d673e60863df422517fc`. The P04.06 application source was tested at `0125c1ab3e06d156fad2ab5bfcbd66c54477873b`; subsequent commits only updated acceptance documentation and did not alter application code.
- P04.06 adds collection export only. It does not change the schema/migrations, implement P04.07 IP whitelist enforcement, perform P04.08 resource acceptance, or deploy to production.

## Implementation and technical review

The implementation adds `GET /api/v1/collections/{id}/export` with mutually exclusive session-cookie or canonical Bearer authorization. It checks credential ambiguity and export grants, keeps authorization/decryption/serialization/success-audit work consistent, commits before sending success bytes, and returns safe compatibility diagnostics without disclosing values. It uses the accepted Compatible Dotenv serializer and does not add a new format profile or migration.

The workspace download and Copy All use the same export endpoint. The curl example writes to a private temporary file and only replaces the destination after a successful complete response. Browser, HTTP, fault-injection, concurrency and round-trip tests cover the implementation. No application source changes were made after the owner-tested SHA.

The accepted six-consumer compatibility corpus remains the P04.03 evidence; it was not represented as a new owner-run P04.06 test. Both hosted CI runs execute P04.03 and P04.06 on the same tested commit, and the P04.03 owner acceptance remains separately recorded in [P04.03 report](phase-04-p04.03-report.md).

## Hosted engineering checks

Both final hosted runs passed all four configured jobs:

| Job | Push CI | PR CI |
| --- | --- | --- |
| Ubuntu 24.04 verify | PASS | PASS |
| Windows 2025 verify | PASS | PASS |
| Import experiment | PASS | PASS |
| Consumers (P04.03, P04.05, P04.06) | PASS | PASS |

The verify jobs cover frontend install/typecheck/build, Go dependency and formatting checks, vet, full tests, embedded executable/native smoke and real Chrome browser flows. Linux additionally runs Go race tests and Docker smoke/recreation. The consumer job runs the pinned experiment scripts. See the linked run records above for exact hosted logs and artifacts.

## Independent owner evidence

On 2026-12-17, the owner ran `./tools/exp-04.06/run.sh` on vm-peer1 against the exact tested source and uploaded the original archive. The reviewer opened the archive, checked the report and result JSON, verified all internal checksums and independently recomputed the outer archive SHA-256.

| Item | Observed value |
| --- | --- |
| Archive | `exp406-d2a385cea89642fda6df8aa035b58f9a.tar.gz` |
| Outer SHA-256 | `dd16c7ad1cdfa504fda85a9773569541efb24bfb7d1b1c230c863806315c0723` |
| Source SHA | `0125c1ab3e06d156fad2ab5bfcbd66c54477873b` |
| Start UTC | 2026-12-17T04:18:32.831Z |
| End UTC | 2026-12-17T04:21:52.877Z |
| Duration through cleanup | 200.046 s |
| Result | SUCCESS |
| Host | Linux amd64 |
| Docker Engine | 29.10.1 |
| Python / Git | 3.12.3 / 2.43.0 |
| Go | 1.26.12 linux/amd64 |
| Lab Node / npm | 26.15.0 / 11.21.3 |
| Google Chrome | 159.0.8154.107 |
| Runtime image | `sha256:3af989d3bcd89535b9ee22af2017518b3c34587073d1b41c44724c7f60cf16e0`, 39,022,904 bytes |

The archive contains `commands.log`, `manifest.json`, `report.md`, `result.json` and `sha256.txt`. All four internal file hashes match `sha256.txt`:

| File | SHA-256 |
| --- | --- |
| `commands.log` | `68e6c22c79cf5a3a21e75d99d0ef17f1c34e4759381980ac1d51fed8205e871a` |
| `manifest.json` | `0b241e63da6a8a5a5459693996f9f1af17fa2973398b42c411615a012903d2d3` |
| `report.md` | `156e518096f5a0990d619c8cf511f2a87cadcb76cfe133ba9554afe9cf7ccf7f` |
| `result.json` | `5c3157bcc07b12c056f8470b7a8185659076e8d2291fd7bfd284cf352bab0e2d` |

The result records 20 commands and all 20 exit codes are zero. The complete Go suite emitted 83 top-level PASS records across nine packages. The Docker runtime, checks and lab images were built; browser and HTTP/curl tests ran in disposable containers with `--network=none`, CPU/memory limits and no owner data-volume mounts; all three experiment image tags were removed at cleanup. The command log contains no emitted test credential marker or full `esat_` credential.

## P04.06 evidence mapping

The following outcomes are supported by the owner archive's actual HTTP/Chrome probe and the Go tests in the same tested source. The hosted CI runs both verify and consumer jobs on that source.

| ID | Criterion | Evidence and outcome |
| --- | --- | --- |
| EXP01 | Session export | PASS — owner probe and `TestCollectionExportCredentialsAndBytes`; expected bytes asserted. |
| EXP02 | Bearer export | PASS — owner probe and Go HTTP test; Bearer bytes equal session bytes. |
| EXP03 | Mixed credentials rejected | PASS — owner probe and Go tests reject simultaneous, repeated or ambiguous credentials. |
| EXP04 | Ungrant/missing target isolation | PASS — ungranted Bearer target is 403; session missing target is 404; Bearer does not authorize non-export routes. |
| EXP05 | Expired/revoked token denied | PASS — Go tests cover both expiry and revocation; owner probe verifies revoked credential denial. |
| EXP06 | All incompatible items safely reported | PASS — Go test injects CR and `__proto__`, returns both safe key/reason diagnostics, and does not disclose values; owner probe verifies 422 and unchanged collection. |
| EXP07 | Decrypt/audit failure does not disclose bytes | PASS — Go tests inject decryption, success-audit and commit failures; no attachment or secret response is returned. |
| EXP08 | Empty collection returns 200 with zero bytes | PASS — owner HTTP probe and Go test. |
| EXP09 | Download, Copy All and API bytes agree | PASS — Chrome compares downloaded file to API response and reads back Copy All on loopback; LAN path verifies the explicit manual-copy fallback. |
| EXP10 | Response headers and no-store | PASS — owner probe asserts success/error content headers, attachment name, length and `Cache-Control: no-store`. |
| EXP11 | curl replaces destination only on complete success | PASS — real curl script uses a private temporary file; prior destination survives 401, 403, 422, revoked-token and truncated-200 responses. |
| EXP12 | Concurrent grant change/export consistency | PASS — `TestExportGrantChangeRace` permits only a complete authorized response or denial; subsequent export after grant removal is denied. |

## Round-trip evidence

| ID | Criterion | Evidence and outcome |
| --- | --- | --- |
| RT01 | Exact key set after import into separate collection | PASS — import/export comparison includes a 1,000-variable collection and verifies the resulting row count. |
| RT02 | Exact UTF-8 value bytes | PASS — byte comparisons include Unicode values; owner probe verifies the expected UTF-8 payload. |
| RT03 | Re-export is byte-identical with matching SHA-256 | PASS — owner probe reports matching source/re-export SHA-256 `994aac2038dc04c94d7801a40fe74e59f281391154e565b743c053f478948445`. |
| RT04 | Maximum-capacity round-trip | PASS — Go test imports, exports and re-imports 1,000 variables including large values, then checks exact bytes and row count. |
| RT05 | Empty collection round-trip | PASS — empty import/export remains zero bytes and zero rows. |
| RT06 | Browser download, Copy All and API agree | PASS — Chrome checks download bytes against API bytes and clipboard text on loopback; line-ending normalization is explicitly accounted for. |
| RT07 | Incompatible map rejects whole output without partial file/clipboard/data change | PASS — API returns safe 422 diagnostics; collection remains unchanged; browser sentinel clipboard and curl destination remain unchanged. |

The owner probe's final result reports `sessionBearerEqual`, `headersNoStore`, `successHeaders`, `emptyZeroBytes`, `grantIsolation`, `mixedRejected`, `nonExportDenied`, `roundTripBytes`, `rejectedCollectionUnchanged`, `curlAtomicReplace`, `curlPreservesOn401403422AndTruncation`, `revokedDenied` and `secretAbsentFromDatabaseAndLogs` as true.

## Evidence boundaries and remaining gate

- On the insecure HTTP LAN origin, Chrome exercises the explicit manual-copy fallback rather than claiming successful Clipboard API read-back. Actual clipboard read-back is verified on loopback. Browser clipboard line endings can be platform-normalized; the test records that boundary.
- The synthetic secret scan covers the disposable test database files and captured server logs, plus the uploaded report archive. It is not proof of physical memory erasure or every possible external clipboard/history state.
- The six-consumer compatibility corpus is carried forward from the separately accepted P04.03 experiment; this P04.06 owner archive does not claim to rerun that corpus.
- No resource threshold or performance acceptance is asserted. Image/RSS/CPU/startup/import/export and other resource measurements remain P04.08 scope.
- No production deployment, existing owner data-volume mutation, migration or old-volume upgrade was performed.
- P04.07 and P04.08 remain unauthorized. Phase 04 / AC04 remains open.

**Conclusion:** P04.06 was formally accepted by the owner on 2026-12-17. PR #6 merged at `67692db85d239b52be34d673e60863df422517fc`, and post-merge main CI 49980480703 passed all four jobs. The accepted application source was tested at `0125c1ab3e06d156fad2ab5bfcbd66c54477873b`; later commits were documentation-only. P04.07 and P04.08 remain unauthorized; Phase 04 / AC04 remains open.
