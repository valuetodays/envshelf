# RES-04.02 — Dotenv serialization and common compatibility research

- Research date: 2026-12-15 (owner laboratory session)
- Status: experiments complete; report prepared for review and archival; product decisions pending
- Repository: https://github.com/valuetodays/envshelf
- Research baseline: `d40f8b6d125e8fc734488f0a3cba53798fbe72fd` (last confirmed during RES-04.01; not rechecked for this report)
- Scope: Phase 04 pre-implementation research; no application code or D01–D10 changes.
- Predecessor: `res-04.01-dotenv-parser-research.md`

## 1. Purpose and acceptance boundary

Start from an independently fixed map of logical string values, rather than treating a particular dotenv spelling as the expected value. Investigate representations that preserve every key and every UTF-8 value byte across the proposed ordinary consumers. Evaluate Compose raw separately. D06 requires lossless export or explicit failure; D07 prohibits evaluation, interpolation and inheritance by EnvShelf. A research prototype is not the production serializer. The report does not approve a new dialect or restrict storage.

For a successfully exported map, exact preservation means equality of expected and observed key sets and UTF-8 bytes, including empty strings, line endings, whitespace and Unicode normalization form. For an unsupported map, the candidate policy is whole-export rejection with no partial file, not silent alteration. Serialization should be deterministic and keys sorted in ASCII/binary order. These are research criteria pending formal Phase 04 task approval.

## 2. Environment and method

Owner laboratory: Ubuntu `vm-peer1`, Docker 29.10.1, Compose v5.8.1 and Python 3.12.3 (versions recorded during RES-04.01); Node v24.24.0, npm 11.21.3, npm dotenv 18.0.10. Node image pinned to `node:24.24.0-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4`. npm package installed in disposable containers with exact version and scripts disabled. Node child processes used an empty environment. Compose removed relevant inherited probe variables and used real containers with no network. No input was executed as shell code. All values were synthetic.

| Label | Consumer |
|---|---|
| Native | Node `--env-file`, observed `process.env` |
| Util | Node `util.parseEnv`, returned object |
| Parse | npm `dotenv.parse`, returned object |
| Config | npm `dotenv.config`, parsed object and `process.env` |
| Service | Compose service `env_file`, container `process.env` |
| Interpolation | Compose `--env-file` plus explicit service environment mappings, container `process.env` |
| Raw | Compose service `env_file` with `format: raw`, separate dialect |

Candidate input bytes were hashed with SHA-256. Initial fixtures contained A, BASE and B sentinel. Duplicate byte-identical candidates within each logical value were merged, preserving strategy aliases. All four Node consumers screened candidates first, followed by both ordinary Compose consumers only for Node survivors. Compose baseline differences were used to detect unexpected variables, excluding dynamic HOSTNAME; the interpolation path explicitly mapped expected keys and the known EXTRA probe. That path does not establish absence of arbitrary unmapped variables. The owner ran the experiments; the report uses the supplied terminal summaries. Full RES-04.02 raw results remain on the owner VM and have not been independently replayed or reviewed in full by the report author.

## 3. Experiment register

| Experiment | Formal consumer calls | Result | Owner evidence directory (under `/tmp`) |
|---|---:|---|---|
| 04.02.01 | 676 | 37 values, 169 unique files; 119 candidates / 35 values survive all Node entries | `envshelf-res040201.h84w5r` |
| 04.02.02 | 238 | 78 candidates / 33 values survive all six ordinary entries | `envshelf-res040202.oeSQWf` |
| 04.02.03 | 104 | 24 candidate files; 96 Node calls + 8 Compose calls; no new common candidate | `envshelf-res040203.A96eRi` |
| 04.02.04 | 45 | 38/45 raw exact round-trips, including 32/37 original values | `envshelf-res040204.X8VMfQ` |
| 04.02.05 | 60 | 57/60 exact; 9/10 collections pass all six; one additional prototype rejection test succeeds | `envshelf-res040205.xK6BwH` |
| **Total** | **1,123** | Excludes baseline runs and N01 serializer-only rejection | |

The counts include deliberate incompatible cases and repeated encodings in the boundary study. They are not a production compatibility rate. No leftover research containers were reported in the Compose runs. Preserve fixtures, expected maps, manifests, runner scripts, raw records, summaries and terminal logs before temporary-directory cleanup; archival has not yet been verified.

## 4. Fixed logical corpus and candidate strategies

E01: unquoted raw value. E02: single-quoted, no escaping. E03: single-quoted, replace apostrophes with backslash-apostrophe. E04: double-quoted, no escaping. E05: double-quoted, replace actual LF with literal backslash-n. E06: JSON string encoding (non-ASCII retained). E07: backtick wrapper. Strategy aliases below may represent the same file. The exact values are defined in `expected.json` from 04.02.01; descriptions are shorthand.

| Value | Description | Node-compatible E strategies | Six-consumer E strategies |
|---|---|---|---|
| V01 | Empty string | 1,2,3,4,5,6,7 | 1,2,3,4,5,6 |
| V02 | hello | 1,2,3,4,5,6,7 | 1,2,3,4,5,6 |
| V03 | 00123 | 1,2,3,4,5,6,7 | 1,2,3,4,5,6 |
| V04 | false | 1,2,3,4,5,6,7 | 1,2,3,4,5,6 |
| V05 | null | 1,2,3,4,5,6,7 | 1,2,3,4,5,6 |
| V06 | Internal ASCII space | 1,2,3,4,5,6,7 | 1,2,3,4,5,6 |
| V07 | Leading/trailing space | 2,3,4,5,6,7 | 2,3,4,5,6 |
| V08 | Space-only | 2,3,4,5,6,7 | 2,3,4,5,6 |
| V09 | Leading/trailing tab | 2,3,4,5,7 | 2,3,4,5 |
| V10 | NBSP boundaries | 2,3,4,5,6,7 | 2,3,4,5,6 |
| V11 | U+3000 boundaries | 2,3,4,5,6,7 | 2,3,4,5,6 |
| V12 | Unicode text and emoji | 1,2,3,4,5,6,7 | 1,2,3,4,5,6 |
| V13 | NFC e-acute | 1,2,3,4,5,6,7 | 1,2,3,4,5,6 |
| V14 | NFD e + combining acute | 1,2,3,4,5,6,7 | 1,2,3,4,5,6 |
| V15 | U+2028/U+2029 | 1,2,3,4,5,6,7 | 1,2,3,4,5,6 |
| V16 | Internal hash | 2,3,4,5,6,7 | 2,3,4,5,6 |
| V17 | Literal variable reference | 1,2,3,4,5,6,7 | 2,3 |
| V18 | Literal default expression | 1,2,3,4,5,6,7 | 2,3 |
| V19 | Dollar + digits | 1,2,3,4,5,6,7 | 1,2,3,4,5,6 |
| V20 | Mixed internal quotes | 1,7 | 1 |
| V21 | Internal apostrophe | 1,4,5,6,7 | 1,4,5,6 |
| V22 | Internal double quotes | 1,2,3,7 | 1,2,3 |
| V23 | Literal backslash-n | 1,2,3,7 | 1,2,3 |
| V24 | Windows path | 1,2,3,7 | 1,2,3 |
| V25 | Trailing backslash | 1,2,3,4,5,7 | 1 |
| V26 | UNC path | 1,2,3,4,5,7 | 1,2,3 |
| V27 | Actual LF | 2,3,4,5,6,7 | 2,3,4,5,6 |
| V28 | Actual CRLF | None | None |
| V29 | Actual CR | None | None |
| V30 | Leading/trailing LF | 2,3,4,5,6,7 | 2,3,4,5,6 |
| V31 | Assignment-like text inside multiline value | 2,3,4,5,6,7 | 2,3,4,5,6 |
| V32 | Synthetic PEM-shaped multiline text | 2,3,4,5,6,7 | 2,3,4,5,6 |
| V33 | Ordinary JSON | 1,2,3,7 | 1,2,3 |
| V34 | JSON with both quotes, hash, variable reference | 7 | None |
| V35 | Whitespace, both quotes, hash, reference, literal backslash-n, Unicode | 7 | None |
| V36 | Literal backticks | 2,3,4,5,6 | 2,3,4,5,6 |
| V37 | Multiple equals signs | 1,2,3,4,5,6,7 | 1,2,3,4,5,6 |

### 4.1 Node and Compose outcomes

| Consumer | Calls | Pass | Value mismatch | Key-set mismatch | Error |
|---|---:|---:|---:|---:|---:|
| Native | 169 | 121 | 46 | 2 | 0 |
| Util | 169 | 121 | 46 | 2 | 0 |
| Parse | 169 | 127 | 41 | 1 | 0 |
| Config | 169 | 127 | 41 | 1 | 0 |
| Service | 119 | 78 | 35 | 0 | 6 |
| Interpolation | 119 | 78 | 35 | 0 | 6 |

Both Compose entries had identical per-candidate status in this sample. E07 does not preserve the expected values across both Compose entries. V25 quoted candidates E02 and E04 failed; unquoted passed. E01/E02 together cover all 33 surviving original values in this corpus, but that does not imply coverage of arbitrary combinations or valid keys. E04 is useful for additional values (e.g., literal outer single quotes or a hash plus apostrophe), as exercised by C02.

## 5. Incompatible boundary investigation (04.02.03)

For V28 and V29, six X strategies were tested: actual single-quoted value, JSON quoting, hexadecimal CR escape, Unicode CR escape, octal CR escape, and backticks. Only X02 (JSON quoting) passed npm Parse/Config, while Native and Util failed every variant. No Compose calls were needed for these two values in this screening step. For V34/V35, X01 (backticks) and X02 (backticks with trailing comment) passed all four Node entries, but failed both Compose entries; escaped hash/dollar, shell-style quote concatenation and the two JSON-derived variants did not pass Node. Four Node survivors yielded eight Compose mismatches. No new common representation was found.

Version-specific source evidence: Node v24.24.0 `src/node_dotenv.cc`, `Dotenv::ParseContent`, removes all CR bytes from its input before parsing and only expands literal backslash-n inside double quotes. The native parser therefore cannot emit a CR from dotenv syntax alone through the observed implementation. It also searches for the next matching quote without an escape-aware closing-quote scan. This supports the observed truncation and CR findings. Reference: https://github.com/nodejs/node/blob/v24.24.0/src/node_dotenv.cc (read during 04.02.03). V34/V35 remain empirical incompatibilities of the tested candidate families, not a universal impossibility proof. No application-specific post-decoding is included in the contract.

## 6. Compose raw study (04.02.04)

The sole strategy was direct `KEY=VALUE` plus LF, sorted keys, no extra quoting or escaping. 32/37 original values passed; V27/V28/V30 mismatched, V31 introduced an extra key, V32 failed consumption (specific error not present in terminal summary). Of eight additional samples, six passed and two mismatched. All 45 calls: 38 pass, 5 mismatch, 1 key-set mismatch, 1 error.

| Value group | Ordinary common | Raw direct |
|---|---|---|
| V01–V26, V33, V36, V37 (29) | Pass | Pass |
| V27, V30, V31, V32 (4) | Pass | Fail |
| V29, V34, V35 (3) | No candidate | Pass |
| V28 (1) | No candidate | Fail |

Correct intersection: 29 both, 4 ordinary-only, 3 raw-only, 1 neither. Per-value union is 36/37, not 37/37; no implication that a mixed collection can use either single format. These numbers supersede the incorrect preliminary diagram.

| Supplement | Expected A hex | Raw observed A hex | Status |
|---|---|---|---|
| W01 (leading CR) | 0d61 | 0d61 | Pass |
| W02 (trailing CR) | 610d | 61 | Mismatch |
| W03 (CR only) | 0d | empty | Mismatch |
| W04 (CR then space) | 610d20 | 610d20 | Pass |
| W05 (literal quotes) | 2268656c6c6f22 | same | Pass |
| W06 (leading hash) | 23736563726574 | same | Pass |
| W07 (leading U+FEFF) | efbbbf68656c6c6f | same | Pass |
| W08 (leading equals) | 3d613d62 | same | Pass |

V31 yielded A=`first` plus an unexpected `ES_PROBE_EXTRA=middle`; the multiline payload was interpreted as assignments. V28 yielded A=`a`, losing CRLF and the following text. Internal/leading CR survived selected inputs, but trailing CR was lost with this exact LF-terminated encoding. Do not claim all possible raw encodings were exhausted. Raw must not be used as an automatic fallback or mixed inline with ordinary dotenv. Its separate consumer contract and safety validation would need owner approval. A possible later profile could conservatively reject LF, trailing CR and other unsupported inputs.

## 7. Complete Collection experiment (04.02.05)

The prototype encoded values with three conservative branches: empty -> empty RHS; unquoted if no boundary whitespace/BOM, no leading quote/backtick, and no hash, dollar, CR or LF; otherwise single-quoted if no apostrophe or CR and not ending in backslash; otherwise double-quoted if no double quote, backslash, dollar or CR; otherwise reject. It used Python `strip()` for its research whitespace guard, not an approved Go implementation. Every output was compared with a reversed input order and was byte-identical. Key validation used `[A-Za-z_][A-Za-z0-9_]{0,127}` and existing storage limits. The prototype did not have a special-key exclusion; C09 was deliberately included to expose this gap.

| Case | Keys | Value bytes | File bytes | Deterministic | Six-consumer result |
|---|---:|---:|---:|---|---|
| C01: 33 common values | 33 | 356 | 648 | Pass | 6/6 |
| C02: compound quoting/whitespace/reference/BOM/multiline | 10 | 112 | 239 | Pass | 6/6 |
| C03: VT, FF, ESC, BS inside values | 4 | 12 | 56 | Pass | 6/6 |
| C04: 128-char key, case distinction, underscore | 5 | 41 | 200 | Pass | 6/6 |
| C05: 65,536-byte Unicode value | 1 | 65,536 | 65,547 | Pass | 6/6 |
| C06: 1,000 variables | 1,000 | 2,890 | 15,890 | Pass | 6/6 |
| C07: 1,000 variables, 1 MiB values | 1,000 | 1,048,576 | 1,061,576 | Pass | 6/6 |
| C08: empty collection | 0 | 0 | 0 | Pass | 6/6 |
| C09: `__proto__` | 2 | 21 | 44 | Pass | 3/6 |
| C10: `constructor`, `toString`, `hasOwnProperty` | 4 | 49 | 100 | Pass | 6/6 |

N01 (GOOD plus V28/V29/V34/V35) returned no serialized bytes and reported exactly the four unsupported keys. The script confirmed that no N01 fixture was created. This is a serializer-prototype negative check only, not acceptance of HTTP export, browser copy/download or token endpoints.

C09 missing `__proto__` in Util, Parse and Config (both parsed and runtime for Config); Native, Service and Interpolation preserved it. C10 preserved all keys. A likely cause is ordinary JavaScript object property semantics, but the specific loss mechanism across these three paths has not been independently source-verified. Do not broaden the restriction to arbitrary object-related names without evidence. Recommend preserving storage/import legality, while treating this key as unsupported for the proposed common export profile until the owner decides. It is not evidence of a security vulnerability in EnvShelf's unimplemented parser.

Total 57/60 pass, 3 key-set mismatches, 9/10 all-six pass. No basis to lower storage limits from these results. The exact combined maximum fixture passed on this Linux-container environment; other platforms, longer inherited environments and different distributions of values at the same limit have not been certified.

## 8. Candidate contract for owner decision (not approved)

1. Keep Phase 03 storage constraints unchanged: 128-character ASCII key, 65,536-byte value, 1,000 variables, 1 MiB total UTF-8 value bytes, valid UTF-8, no NUL. Distinguish storage from import and export compatibility.
2. Default ordinary profile targets the six tested entries with explicitly documented versions/modes, clean or non-conflicting environments. Raw is a separate possible future profile, not a default requirement or automatic fallback.
3. Consider a deterministic conservative selector based on the prototype. Check keys as well as values. Reject actual CR, unsupported compound syntax and known incompatible keys such as `__proto__` for the common profile. A refusal means the implemented profile has no supported representation, not necessarily that every conceivable syntax is impossible.
4. Validate the entire collection before exposing output bytes. Report safe key identifiers and reason codes without values; ensure no partial response, file, clipboard content or successful token export on incompatibility. Define precise UI/API semantics in the later task specification.
5. Emit UTF-8 without BOM, LF record terminators, sorted keys, no remarks. Preserve actual logical LF where supported. No evaluation, interpolation, inheritance, silent normalization, automatic quote escaping beyond the approved grammar, or fallback to a different profile. A logical trailing backslash or BOM inside a value is data.
6. Import grammar must be designed and tested separately so EnvShelf can read its own supported output exactly. Storage validation must precede lossy string decoding. Detect duplicates before map insertion. Consider strict quote handling, BOM handling, syntax whitespace, explicit equals, comments and optional export prefix in RES-04.03. Do not blindly use the behavior of any tested library as the import contract.

## 9. Limits and next work

This report is based on owner-supplied terminal summaries, with large detailed RES-04.02 JSON/JSONL evidence still on the VM. No independent second host execution or complete raw-evidence audit has been performed. Some boundary candidates repeat earlier bytes. The fixed corpus is finite, not an exhaustive formal proof of the prototype's predicates. Full product implementation, randomized/adversarial tests, safe HTTP payload limits, preview/revision atomicity, access-token scope and error semantics remain to be designed. Compose interpolation tests map known keys only, and runtime baseline subtraction is not a universal key-absence proof. The current environment is Linux; versions and priority behavior must be stated. No shell compatibility is promised.

RES-04.02 experiments are complete with documented findings and one expected research limitation (C09). The prototype is not accepted as production code. Preserve evidence and archive both reports before implementation; RES-04.03 should resolve common-profile scope, unsupported-value/key handling and import grammar with explicit owner approval. Then proceed to RES-04.04 (preview, transaction, revision), RES-04.05 (tokens and grants), and RES-04.06 (task specification and acceptance criteria). No change to product decisions or repository state is implied by this report.
