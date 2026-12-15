# RES-04.03 — Confirmed dotenv import and export decisions

- Status: all seven decisions individually confirmed by the owner on 2026-12-15.
- Scope: Phase 04 pre-implementation product contract; not authorization to implement.
- Baseline: `92da12ac05ebf1f46d711f26197e177c04da3ba1`.
- Authority: clarifies D05–D07 in [D01–D10](03-product-decisions.md); does not replace the original decisions.
- Evidence: [RES-04.01](../research/res-04.01-dotenv-parser-research.md) and [RES-04.02](../research/res-04.02-dotenv-serialization-research.md). These reports retain their historical status and limitations.

## RES-04.03-01 — Independent storage and export contracts

Keep all existing Phase 03 storage constraints: ASCII keys matching the existing 1–128-character identifier rule, valid UTF-8 values without NUL, at most 65,536 value bytes per variable, 1,000 variables and 1 MiB aggregate value bytes per collection; existing remark constraints are unchanged.

Do not prohibit storage, editing, copying or otherwise valid imports merely because the common dotenv export profile cannot preserve a key or value. Never modify stored data to make export possible. Actual CR, CRLF, unsupported compound strings and the key `__proto__` illustrate the distinction. Storage legality is not an export guarantee.

## RES-04.03-02 — One Compatible Dotenv export profile

Phase 04 targets these six ordinary consumer entrypoints:

| Consumer | Entry |
| --- | --- |
| Docker Compose | CLI --env-file with explicit service environment mappings |
| Docker Compose | service env_file (ordinary format) |
| Node.js | --env-file |
| Node.js | util.parseEnv() |
| npm dotenv | dotenv.parse() |
| npm dotenv | dotenv.config() |

Browser download, Copy All and the access-token export API use one backend serializer and the same bytes for the same logical key/value map. Retain the stable collection ID and D06 no-cache requirement.

Output is UTF-8 without BOM, LF record terminators, keys in ascending case-sensitive ASCII order, no remarks. Preserve logical value bytes; choose a supported representation based on value content. Do not evaluate references or normalize values. Empty collection output is zero bytes. Serialization is deterministic.

Compatibility is bounded by documented consumer versions and consumption conditions, not a universal dotenv or shell guarantee. Initial research used Compose v5.8.1, Node v24.24.0 and npm dotenv 18.0.10. Use real pinned consumers in regression testing with clean or non-conflicting environments; Compose CLI interpolation requires explicit mappings. Research results are not product implementation acceptance.

The conservative unquoted/single-quoted/double-quoted prototype is a starting point, not an approved exhaustive algorithm. The task must specify safe predicates consistent with the import grammar and test adversarial combinations.

## RES-04.03-03 — Whole-export rejection

Validate the whole collection before exposing any success bytes. If any key or value cannot be losslessly represented by this profile, reject the entire export. Return all reliably identified incompatible items together, with safe key identifiers and reasons but never raw values. The known incompatible key `__proto__` must be rejected for this profile, not for storage or import. Reject actual CR and any value for which the implemented profile has no supported representation. This is not a claim that all imaginable encodings of compound values are impossible.

Do not produce a partial file, alter the clipboard on compatibility failure, return partial dotenv content or change stored data. API compatibility errors use HTTP 422 Unprocessable Content and a structured error response. Exact payload fields remain for the task design. Individual key/value copy, reveal and edits remain available under their existing rules. No compatibility-status column or mandatory export check on variable save in Phase 04.

## RES-04.03-04 — Defer specialized profiles

Implement only Compatible Dotenv in Phase 04. No format-selection API parameter, automatic raw fallback, specialized serializer, or speculative extension architecture/database fields. Retain the Compose raw and consumer-specific research for possible future owner-approved work; no delivery commitment.

## RES-04.03-05 — EnvShelf-owned strict import grammar

Parse input according to an explicit EnvShelf grammar, not the undocumented behavior of any single consumer. All decoded values are strings. No number, boolean or null coercion.

### Records and whitespace

- Accept explicit KEY=VALUE assignments, optional export prefix, whitespace around the equals sign, empty RHS, blank lines and standalone comments.
- Accept a leading UTF-8 BOM and remove it as file syntax; accept LF and CRLF record separators. Do not globally normalize the entire input.
- Trim surrounding whitespace on unquoted values; preserve quoted leading/trailing whitespace. Interior unquoted apostrophes and quotes are data, as illustrated by the approved examples.
- Single and double quotes may delimit multiline values. Preserve actual line-ending characters inside quoted values.
- Recognize the following semantics:

| Input | Logical value |
| --- | --- |
| APP_NAME=EnvShelf | EnvShelf |
| EMPTY= | empty string |
| PORT=03306 | 03306 |
| DEBUG=false | false |
| APP_NAME = EnvShelf | EnvShelf |
| export APP_NAME=EnvShelf | EnvShelf |
| A=hello world | hello world |
| A= hello [space] | hello |
| A=' hello ' | space + hello + space |
| A=" hello " | space + hello + space |
| A=it's ok | it's ok |
| A='say "hello"' | say "hello" |
| A="it's ok" | it's ok |

### Escapes

Unquoted and single-quoted contents use literal backslash semantics. Double-quoted contents decode only the following approved escape sequences:

| Source sequence | Decoded character |
| --- | --- |
| \n | LF (U+000A) |
| \r | CR (U+000D) |
| \t | TAB (U+0009) |
| \\ | backslash (U+005C) |
| \" | double quote (U+0022) |

Unknown double-quoted escapes are errors. Real CR and LF inside quoted values remain data, independently of escaped representations.

### Comments

In unquoted values, a hash preceded by a space or TAB begins a trailing comment; otherwise the hash is literal. A standalone comment line is ignored. Hashes inside quotes are literal. A trailing comment following a closed quoted value is allowed.

| Input | Logical value |
| --- | --- |
| A=abc#123 | abc#123 |
| A=abc #123 | abc |
| A='abc #123' | abc #123 |
| A="abc #123" | abc #123 |
| A=#123 | #123 |
| A="abc" # comment | abc |

### No evaluation

Store dollar references, default expressions and command-like strings literally. Never resolve environment variables, cross-collection references or inheritance, and never execute input as code. For example, DB_URL="mysql://${DB_HOST}:3306" stores mysql://${DB_HOST}:3306, PRICE=$100 stores $100, and COMMAND=$(echo test) stores $(echo test).

The import grammar deliberately accepts some data that cannot be exported by Compatible Dotenv (for example double-quoted escaped CR). It need not accept every external dialect. Precise lexical edges not individually discussed (e.g. whitespace-only RHS followed by another record, hash immediately after a closing quote, whitespace before a leading hash, the complete syntax-whitespace set, bare CR outside quotes and unapproved quote forms) must be specified and reviewed before implementation; do not infer owner approval of additional syntax.

## RES-04.03-06 — Strict validation and atomic import

Reject duplicate input keys even when their values match; do not use first-wins or last-wins. An input key matching an existing collection key is not a duplicate input error and is handled by the selected import mode.

Reject invalid key syntax, missing equals, colon instead of equals, unterminated quotes, non-comment trailing content after closing quotes, unknown double-quoted escapes, invalid UTF-8, NUL and any breach of existing value or resulting collection limits. Do not silently skip malformed content. Valid but non-exportable logical data remains importable.

Report all reliably recoverable errors where feasible; stop further parsing when record boundaries cannot safely be determined. Errors include line number, safe key identifier when reliably known and reason; duplicate errors identify the first definition line. Do not echo values or raw dotenv input. In particular, an invalid candidate key must not expose arbitrary malformed input or secret fragments. Preview with errors cannot be confirmed.

Empty, blank-only and comment-only inputs are valid zero-variable input:

| Mode | Result |
| --- | --- |
| Merge & Overwrite | No change |
| Merge & Skip | No change |
| Replace All | Clear collection; show deletion count explicitly in preview and require confirmation |

Preview does not mutate collection data. Failure does not partially write variables or change revision. Retain D05 transaction and confirmation requirements; exact preview binding, revision semantics and transaction implementation are RES-04.04 work.

## RES-04.03-07 — Logical and deterministic byte round-trip

Let V be a logical key/value map accepted for Compatible Dotenv export, S the serializer and P the EnvShelf parser.

- P(S(V)) = V: exact key-set and UTF-8 value equality.
- S(P(S(V))) = S(V): exact serialized byte equality (also verify SHA-256).

The round-trip includes empty values, case, Unicode spelling and internal line endings. Test importing into a separate collection with Replace All. It does not preserve remarks, variable IDs, collection IDs, revisions, timestamps or access-token grants. Dotenv is not a backup format; full backup/restore belongs to Phase 05.

Third-party input need not be reproduced byte-for-byte; comments, input order, original quote style and formatting are not preserved. Only the parsed logical data is preserved. Do not infer remark conversion from comments.

### Required round-trip acceptance coverage

These owner-confirmed requirements must be carried into the Phase 04 task and acceptance matrix; they have not yet been implemented or passed.

| ID | Requirement |
| --- | --- |
| RT01 | Export and re-import preserves the exact key set. |
| RT02 | Every value matches its original UTF-8 bytes. |
| RT03 | Re-export is byte-identical, with matching SHA-256. |
| RT04 | Maximum-capacity collection completes the round-trip. |
| RT05 | Empty collection completes the round-trip. |
| RT06 | Browser download, Copy All and API output content agree. |
| RT07 | Incompatible data is explicitly rejected without partial output. |

Browser text/clipboard normalization and direct-copy feasibility must be checked against the confirmed logical-byte contract; do not silently relax it. Existing deferred Phase 06 UX work is not authorized here.

## Next work

RES-04.03 is complete as a product decision record. RES-04.04 defines preview, transaction and revision mechanics, including exact input binding, capacity and stale-state handling. RES-04.05 defines Access Token and grants. RES-04.06 prepares the implementation task and acceptance criteria. No Phase 04 application code, migration, endpoint or UI has been implemented or accepted by this decision record. Implementation still requires an approved task and explicit owner authorization.
