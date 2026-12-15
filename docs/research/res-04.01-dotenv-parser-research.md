# RES-04.01 — Dotenv parser behavior research

- Research date: 2026-12-15 (owner's laboratory session)
- Status: experiments complete; report prepared for repository archival; product decisions pending
- Repository: https://github.com/valuetodays/envshelf
- Baseline main: `d40f8b6d125e8fc734488f0a3cba53798fbe72fd` (confirmed again at report preparation)
- Scope: Phase 04 pre-implementation research. No application implementation or change to D01–D10.

## 1. Purpose and acceptance boundary

Determine how actual dotenv consumers handle text, whitespace, quoting, escapes, interpolation, multiline values and malformed input. Separate parsing from runtime environment injection. This report records observations, not a universal dotenv specification or a certification of EnvShelf's future serializer. D05 requires duplicate rejection and atomic import; D06 requires lossless export or failure; D07 requires literal values without interpolation, inheritance or evaluation. Existing Phase 03 constraints remain in effect.

## 2. Environment and methodology

Owner laboratory: Ubuntu `vm-peer1`, Docker 29.10.1, Compose v5.8.1, Python 3.12.3, Node v24.24.0, npm 11.21.3, npm dotenv 18.0.10. Node image: `node:24.24.0-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4`. npm dotenv installed with `--save-exact --ignore-scripts --no-audit --no-fund` in disposable containers. Go and npm toolchains are containerized; no host Node installation was required. No production secrets or business data were used.

| ID | Consumer | Observation boundary |
|---|---|---|
| P01 | Compose `--env-file` | YAML interpolation followed by real container `process.env` |
| P02 | Compose service `env_file` | Real container `process.env` (early config observations later replayed) |
| P03 | Compose service `env_file`, `format: raw` | Real container `process.env`, baseline difference |
| P04 | Node `--env-file` | Child process `process.env` |
| P05 | Node `util.parseEnv` | Returned JavaScript object |
| P06 | npm `dotenv.parse` | Returned JavaScript object |
| P07 | npm `dotenv.config` | Returned parsed object and actual `process.env` |

Use byte-generated fixtures, UTF-8 hex and lengths, complete probe-key sets, and sentinel values. Compare exact bytes rather than display text or length alone. Relevant inherited probe variables were removed. No input was sourced or evaluated as a shell script. Experiments use representative subsets for P01, P03 and P07, not a complete seven-entrypoint Cartesian matrix. The owner ran the experiments; this report is derived from the supplied terminal evidence, not a second execution on an independent host.

## 3. Experiment register

All directories below are owner-host paths under `/tmp`, not files already present in Git. Preserve them before temporary-directory cleanup. Counts are per experiment and should not be pooled as a compatibility percentage; some are repeats, config observations or deliberate rejection cases.

| Experiment | Inputs / calls | Outcome | Evidence directory |
|---|---|---|---|
| 04.01.01 | 1 file, 5 values, 4 entries | 2 value differences | `envshelf-res040101.Mx8lA2` |
| 04.01.02 | 1 file, 18 values, 4 entries | 14/18 agree; 2 missing observations | `envshelf-res040102.PNxugM` |
| 04.01.02-A | 12 files, 36 calls | Node cross-line issue isolated, 6/12 inputs | `envshelf-res040102a.1rfQtF` |
| 04.01.03 | 16 files, 64 calls | 8/16 agree, all sentinels preserved | `envshelf-res040103.YIlXAY` |
| 04.01.04 | 20 files, 80 calls | Config output agrees in 5/20 | `envshelf-res040104.5u1YHp` |
| 04.01.04-A | 20 files, 20 runtime + 20 config calls | 7 config/runtime differences; corrected agreement 9/20 | `envshelf-res040104a.77bskI` |
| 04.01.05 | 18 files, 72 calls | 10/18 agree; 8 differ | `envshelf-res040105.h6fKNY` |
| 04.01.06 | 20 files, 80 calls | 61 exact, 18 mismatch, 1 rejection; common 14/20 | `envshelf-res040106.EvgJvt` |
| 04.01.07 | 20 files, 80 calls | 74 returned, 6 failed, no capture errors | `envshelf-res040107.lcEaVa` |
| 04.01.08-A | 18 files, 36 calls | All config/runtime pairs agree; 39 tested values | `envshelf-res040108a.XIHYFP` |
| 04.01.08-B | 22 files, 22 runtime calls | 21 returned, 1 rejection; same observed semantics as P02 | `envshelf-res040108b.dXoYFn` |
| 04.01.08-C | 28 files + baseline | 27 returned, 1 OCI failure, 1 extra-key case | `envshelf-res040108c.znnSCU` |
| 04.01.08-D | 24 clean + 2 collisions | 24/24 parsed agreement; 23/24 clean runtime agreement | `envshelf-res040108d.fra3kO` |

Initial input SHA-256: S01 `48eb7e5126c672855f9da5d5d5f95b6928faf4ce07d1eeb31f94a44deb24b536`; S02 `54cabff03385a0506a65fb9ccb75caa4a69b982ddf3df3d38ae2e02fbfe5a78b`. Later fixture hashes are in experiment JSON records where collected. RES-04.01.06 summary was regenerated successfully after fixing the log reader; no parser rerun was needed.

## 4. Findings

For the following tables, C = P02 runtime, N = P04/P05 (same observed values in these cases), D = P06. `LF`, `CR`, `TAB`, `BS` in square brackets denote actual control characters; backslashes outside those markers are literal. Agreement is not necessarily correctness.

### F01 — Basic values and whitespace

All tested entries preserve ordinary numbers/booleans/null as strings, internal ASCII spaces, and explicitly quoted empty strings. Unquoted outer ASCII spaces and tabs were trimmed in the tested cases. Quoted spaces/tabs were preserved. For unquoted NBSP around `a`, C and D returned `61`, N returned `c2a061c2a0`. For unquoted U+3000 around `a`, C returned `e3808061`, N `e3808061e38080`, D `61`. Quoted NBSP and U+3000 were preserved (U05/U06).

### F02 — Node cross-line consumption

A01 `A=\nB=second\n` returns two keys. A02–A06 and A09 (one or more ASCII spaces/tabs after `=`, with a following definition, including CRLF and intervening blank line) return A=`ES_PROBE_B=second`, 17 bytes, with B absent in both Node entries. A07 with intervening comment, A08a/b at EOF and A10a/b explicit quoted empty values did not exhibit the issue. npm dotenv returned the intended maps for all 12. This is an observed behavior of the tested version, not a source-level diagnosis. Never emit an unquoted whitespace-only RHS; do not trim across definition boundaries.

### F03 — Quote and escape incompatibilities

| Case | RHS spelling | C | N | D |
|---|---|---|---|---|
| Q01 | `a\b` | `a\b` | same | same |
| Q02 | `'a\b'` | `a\b` | same | same |
| Q03 | `"a\b"` | `a[BS]` | `a\b` | `a\b` |
| Q04 | `a\nb` | `a\nb` | same | same |
| Q05 | `'a\nb'` | `a\nb` | same | same |
| Q06 | `"a\nb"` | `a[LF]b` | same | same |
| Q07 | `"a\\nb"` | `a\nb` | `a\[LF]b` | `a\[LF]b` |
| Q08 | `"say \"hello\""` | `say "hello"` | `say \` | `say \"hello\"` |
| Q09 | `'it\'s ok'` | `it's ok` | `it\` | `it\'s ok` |
| Q10 | `"it's ok"` | `it's ok` | same | same |
| Q11 | `'say "hello"'` | `say "hello"` | same | same |
| Q12 | `"a\\b"` | `a\b` | `a\\b` | `a\\b` |
| Q13 | `abc\` | `abc\` | same | same |
| Q14 | `"abc\\"` | `abc\` | `abc\\` | `abc\\` |
| Q15 | backticks around `a b` | keeps backticks | `a b` | `a b` |
| Q16 | `"it's \"ok\""` | `it's "ok"` | `it's \` | `it's \"ok\"` |

JSON-style blanket escaping is unsafe. Single quotes are a promising candidate, not a universal encoder: U19 fails in C when a single backslash precedes the closing quote. Its unquoted counterpart U18 works in all four primary entries. All Q sentinels remained intact.

### F04 — Comments, interpolation and configuration output

| Case | RHS | C runtime | N and D |
|---|---|---|---|
| H01 | `abc#123` | `abc#123` | `abc` |
| H02 | `abc #123` | `abc` | same |
| H03/H04 | quoted `abc#123` | `abc#123` | same |
| H05 | `#123` | `#123` | empty |
| H06 | `"abc" # comment` | `abc` | same |
| H07/H09 | unquoted/double-quoted `${ES_PROBE_BASE}` | `anchor` | literal expression |
| H08 | single-quoted `${ES_PROBE_BASE}` | literal expression | same |
| H10 | `$ES_PROBE_BASE` | `anchor` | literal expression |
| H11 | single-quoted `$ES_PROBE_BASE` | literal expression | same |
| H12 | `${ES_PROBE_MISSING}` | empty | literal expression |
| H13 | `${ES_PROBE_MISSING:-fallback}` | `fallback` | literal expression |
| H14 | `${ES_PROBE_BASE:-fallback}` | `anchor` | literal expression |
| H15 | `$100` | `$100` | same |
| H16 | `$${ES_PROBE_BASE}` | `${ES_PROBE_BASE}` | two dollar signs |
| H17 | `"\${ES_PROBE_BASE}"` | `${ES_PROBE_BASE}` | retains backslash |
| H18/H19 | unquoted/single-quoted `$(echo probe)` | literal text | same |
| H20 | `"abc#${ES_PROBE_BASE}"` | `abc#anchor` | literal text |

C `config --format json` doubles the observed dollar sign relative to runtime in H08/H11/H15/H16/H17/H18/H19. This is a measured intermediate-output difference. Runtime is the compatibility oracle. The early S01/S02/Q01–Q16 config results were independently replayed by the owner and matched runtime in all 18 files. P01 matched the observed P02 semantics for the 22 selected cases, including D10's undefined variable and U19's rejection. A marker inserted by the test YAML distinguishes undefined from empty; it is not a value from the dotenv file. No command substitution was observed in H18/H19. Do not generalize to shell execution or arbitrary consumers.

### F05 — Newline preservation

| Cases | RHS representation | C | N | D |
|---|---|---|---|---|
| M01/M02/M03 | quoted real LF or double-quoted `\n` | `a[LF]b` | same | same |
| M04 | single-quoted `\n` | `a\nb` | same | same |
| M05/M06/M18 | quoted real CRLF | `a[CR][LF]b` | `a[LF]b` | `a[LF]b` |
| M07 | double-quoted `\r\n` | `a[CR][LF]b` | `a\r[LF]b` | `a[CR][LF]b` |
| M08/M09 | quoted real CR | `a[CR]b` | `ab` | `a[LF]b` |
| M10 | double-quoted `\r` | `a[CR]b` | `a\rb` | `a[CR]b` |
| M11 | single-quoted `\r` | `a\rb` | same | same |
| M12/M13/M14 | leading/trailing/consecutive LF in single quotes | exact | exact | exact |
| M15 | double-quoted real TAB | `a[TAB]b` | same | same |
| M16 | double-quoted `\t` | `a[TAB]b` | `a\tb` | `a\tb` |
| M17 | real LF within CRLF-delimited file | `a[LF]b` | same | same |

No shared lossless representation for a real CR or CRLF has yet been found for the ordinary consumers. This is not an impossibility proof. Preserve Phase 03 storage capability; do not normalize the logical value. The record terminator and newline bytes inside a value are distinct. A future export contract must define that distinction explicitly.

### F06 — Unicode and realistic values

U01–U07, U08/U09, U13–U15, U17/U18 passed all four primary entries. NFC `c3a9` and NFD `65cc81` remained distinct. U07 `61e280a862e280a963` preserved U+2028/U+2029. U10 and U12 passed only C. U11/U16/U20 mismatched in all four entries. U19 rejected by C but passed the other three. Per-entry exact counts: C 16, N CLI 15, N util 15, D 15. Total 61/80, shared 14/20. A Windows path `C:\new\test` in double quotes changed from 11 bytes to 9 (C) or 10 (N/D); unquoted and single-quoted versions worked. Complex JSON with apostrophe, dollar expression and hash may be truncated, expanded or retain extra backslashes depending on the consumer. No universal representation was established.

Evidence tooling correction: Python `splitlines()` split JSON log records at real U+2028/U+2029. Reading bytes, decoding UTF-8, and splitting only on LF fixed the summary. Owner reran aggregation and obtained the same counts. Future structured logs should define framing explicitly; avoid generic Unicode line splitting for dotenv syntax.

### F07 — Malformed inputs and duplicate definitions

| Case | Condition | C | N | D |
|---|---|---|---|---|
| D01 | normal | normal | normal | normal |
| D02/D03 | duplicate, different/same value | last wins / one entry | same | same |
| D04 | export prefix | accepted | accepted | accepted |
| D05/D06/D07 | dot, hyphen, leading digit in key | accepted | accepted | accepted |
| D08 | space inside key | rejected | accepted | omitted |
| D09 | whitespace around assignment | trimmed | trimmed | trimmed |
| D10 | no equals | not injected | omitted | omitted |
| D11 | colon delimiter | accepted | omitted | accepted |
| D12/D13 | unclosed quote | rejected | literal opening quote | literal opening quote |
| D14 | trailing text after quote | ignored trailing text | ignored trailing text | entire RHS |
| D15 | leading BOM | removed | key begins U+FEFF | removed |
| D16 | BOM before second key | rejected | key begins U+FEFF | removed |
| D17 | invalid UTF-8 in value | visible U+FFFD | visible U+FFFD | visible U+FFFD |
| D18 | invalid UTF-8 in key | rejected | visible U+FFFD | omitted |
| D19 | NUL in value | OCI start failure | CLI truncates; util retains | retains |
| D20 | comments/blank lines | normal | normal | normal |

All 74 returned results retained the sentinel; C had 5 parser rejections and 1 OCI start failure. D15 changed the base key in N CLI/util. Rejection of duplicates must happen before collapsing into a map. Existing ASCII key contract `[A-Za-z_][A-Za-z0-9_]{0,127}` is stricter than several observed consumers. Invalid UTF-8 must be validated on raw input bytes; the Node string capture boundary cannot identify precisely which Compose layer replaces invalid bytes. NUL is already excluded by the storage contract.

### F08 — Compose raw is a separate dialect

P03 preserved the literal RHS including outer quotes, dollars, backslashes, spaces and inline hash in the tested single-line cases. D10 absent, D15 BOM removed, D19 OCI failure. R01 preserved `2020612020`; R02 empty; R04 CRLF record terminator removed. M01/M05 returned only `'a`, rather than multiline content. M08 preserved internal CR with surrounding quote bytes. R03 interpreted a line inside a nominal quoted multiline value as an extra variable (`ES_PROBE_EXTRA=middle`), and A was truncated to `'first`. 27/28 runtime successes, 27 sentinels, one extra-key case. U19 returned outer quotes literally, not the intended Windows path without quotes. No leftover test containers were reported. Do not apply ordinary dotenv quote conventions to raw files or use raw as an unrestricted multiline transport. Raw is a potential separate profile, subject to owner approval, not part of the proposed default ordinary compatibility set.

### F09 — npm runtime injection and precedence

P07: all 26 calls exited zero, no config errors, all sentinel values intact. For 24 clean environments, `parse == configParsed` in all and `parse == runtime` in 23. D19 was the only clean mismatch: `610062` in parsed maps, `61` in runtime. D01 with inherited `host-value`: default keeps existing value, override true installs `first` from file. R03 preserves the entire 32-byte multiline value and does not produce EXTRA, unlike raw. Byte and keyHex consistency of all 26 uploaded records was checked independently at report preparation. Parsing fidelity and environment priority are separate concerns.

## 5. Candidate product constraints (not new approved decisions)

- Retain D05/D07 and Phase 03 storage limits. Validate raw UTF-8 and NUL before decoding; validate keys; detect duplicate definitions before map construction; do not evaluate expressions, interpolate, inherit or execute. Reject whole import for malformed definitions; avoid partial writes.
- Consider accepting a single BOM only at byte offset zero, optional `export` prefix, ASCII syntax whitespace, comments and blank lines. Reject bare keys, alternate delimiters, unmatched quotes and invalid trailing tokens. Preserve U+FEFF inside valid values. These grammar details need RES-04.03 approval.
- Choose candidate representations based on the logical value; do not always use single quotes, double quotes or JSON escaping. Prove exact key-set equality and byte equality for each supported consumer. Reject export atomically when no approved representation is available; no silent CR removal, normalization, interpolation or partial collection output.
- Consider ordinary consumers P01, P02, P04, P05, P06, P07 as a default compatibility target, with P03 as a separate optional dialect. This is a research recommendation only; final scope requires owner approval.
- State consumer version, mode and environment-precedence prerequisites in future documentation. Never claim compatibility with shell sourcing, arbitrary dotenv libraries, other versions, or all operating systems based on this study.

## 6. Limitations and next work

This is an empirical, Linux-container-based study; parser source analysis, platform/version portability, all seven-entrypoint full corpus replay and large collection boundaries remain open. P01/P03/P07 used subsets. For malformed bytes, reported hex is the UTF-8 encoding of visible JavaScript strings, not a raw OS environment capture. Probe filters and raw baseline-difference collection are not general proofs of absence of unrelated keys. Some early cases put multiple definitions in one file; the isolated follow-up resolved the Node cross-line ambiguity. U11/U20 observed an undefined `VAR` in the tested Compose environment, not a general test of arbitrary inherited variables. D10 used isolated environment and does not establish behavior when the variable exists externally. No source-level explanation is claimed for Node CR or whitespace behavior.

RES-04.02 should freeze a logical-value corpus independently of candidate syntax, generate deterministic candidate representations (unquoted, single/double-quoted with explicitly specified transformations), use isolated files and exact expected maps, and evaluate against the six ordinary entries plus raw as a separate research target. Include compound values, trailing backslashes, LF/CR/CRLF, empty vs whitespace, NFC/NFD, synthetic PEM, assignment-like lines, and multi-key sorted collections. Record rejected, missing, extra and mismatch cases distinctly; no finite search proves universal impossibility. Consider source inspection for CR behavior and version-specific limitations. After RES-04.02, obtain owner approval for grammar/profile/unsupported-value policy in RES-04.03 before writing the implementation task specification.

## 7. References

- Docker Compose interpolation: https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/
- Compose service env_file: https://docs.docker.com/reference/compose-file/services/#env_file
- Compose config discussion: https://github.com/docker/compose/issues/12315
- Node environment variables: https://nodejs.org/api/environment_variables.html
- npm dotenv: https://github.com/motdotla/dotenv

Official references are supplementary; experiment outcomes are from the owner's recorded runs. No product code or confirmed decision was modified by preparing this report.
