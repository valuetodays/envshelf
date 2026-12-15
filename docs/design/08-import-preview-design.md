# RES-04.04 — Confirmed import preview, transaction and revision design

- Owner confirmation: 2026-12-15, all seven decisions individually confirmed.
- Baseline: `c6db6f7ea00dbc0cf7256787c4995f7cff6fba96`.
- Authority: D05–D07 and [RES-04.03](../product/04-dotenv-decisions.md).
- Status: confirmed design; implementation, formal task approval and acceptance remain pending.

## RES-04.04-01 — Import modes and differential writes

Key equality is case-sensitive. Value equality is exact UTF-8 byte equality after parsing.

| Condition | merge_overwrite (default UI choice) | merge_skip | replace_all |
| --- | --- | --- | --- |
| Incoming key absent from collection | Added | Added | Added |
| Existing key, different incoming value | Updated | Skipped | Updated |
| Existing key, identical incoming value | Unchanged | Skipped | Unchanged |
| Existing key absent from input | Retained | Retained | Deleted |

Replace All defines the final logical key/value map, not a physical delete-and-recreate procedure. Use differential updates in all modes.

New variables receive new IDs, empty remarks, current UTC creation/update timestamps and freshly encrypted values. Existing keys retain ID, remark and creation timestamp. Change only the value, envelope (fresh nonce with existing ID AAD) and update timestamp for actually changed values. Unchanged, retained and skipped rows preserve every stored field. Delete only keys absent from Replace All input. Do not infer remarks from comments.

Empty input is valid: either merge mode is a no-op; Replace All deletes all existing variables with explicit preview counts and confirmation. Existing storage rules are unchanged.

## RES-04.04-02 — Preview contents and lifecycle

The flow is input (paste/file and mode), preview, human confirmation. The backend computes the entire differential plan and returns the six action categories above, before/after counts and current revision. Default presentation masks values; the preview response contains no plaintext values or value hashes. Show target collection and mode and make destructive counts clear. Show No changes to import when added, updated and deleted are all zero; disable confirmation for this plan in the UI. A legitimate no-op Apply remains safe.

Preview is temporary and read-only with respect to collection data. Do not create an import_previews table or persistent preview cache. Retain original input and preview only in browser runtime memory, and use request-local backend memory for parsing and comparison. No LocalStorage, SessionStorage or IndexedDB for input or preview. No server-side temporary plaintext upload file.

Changing input, file, mode or target invalidates the UI preview. Refresh, closing the dialog, logout or detected session loss clears it. A stale revision is rejected on Apply. Discard late preview responses that no longer correspond to the current input/target/mode. Session revocation is enforced at the server; the browser cannot detect it instantaneously without a request.

## RES-04.04-03 — Stateless Preview Token

A successful preview issues an opaque HMAC-SHA256 authenticated token valid for 15 minutes. Its authenticated fields bind format version, user ID, current session identity, collection ID, revision, import mode, input binding, issue time and expiry. Bind the exact original decoded input bytes (not a reserialized logical map) using keyed HMAC-SHA256; never expose a plain input digest or embed input/value plaintext. Use an unambiguous encoding of fields and constant-time MAC verification.

Generate dedicated cryptographically random signing and input-binding key material at process startup; use independent keys or explicit domain separation. Do not reuse the database encryption key or add deployment configuration. Keep these keys only in process memory. Never expose raw session credentials in the token; bind to a safe session identity or keyed binding. Restart invalidates all old preview tokens. A malformed/tampered token, expiry, changed input/mode/target/user/session or stale revision must prevent import. Token is not an authentication credential: valid enabled cookie session and existing Host/Origin rules still apply. Reparse and validate the submitted original input at Apply.

No persistent token or consumption record. A successful changed import increments revision and blocks replay of that token. Repeated valid no-op requests remain no-ops while all bindings are valid. Do not claim exactly-once token consumption or general idempotency. Token signing format, size bound, canonical time encoding and expiry recheck at transaction entry must be specified in the task; no custom cryptographic primitive.

## RES-04.04-04 — Collection-level optimistic concurrency

Retain the Phase 03 revision rules. Any actual variable create, key/value/remark edit, nonempty deletion or changed import increments revision and invalidates an older preview. No-op edits, reads, reveals and copies of values do not increment it. Collection rename/move preserves ID and revision, so it need not invalidate a preview; use the current collection identity/name/location in subsequent UI state. Collection deletion rejects Apply as missing target. An independently copied collection has a different stable ID and cannot use the source preview token.

Reject any revision mismatch, including changes to unrelated keys or remarks, with 409 conflict. No variable-level merge, automatic reconciliation or force option. Retain the input and mode when a conflict occurs, require a fresh preview and a new human confirmation. Do not automatically apply.

Inside the existing SQLite write-protected transaction, revalidate session, target and revision before computing and applying the current differential plan. No check-then-write gap. Do not introduce Redis locks, a collection lock table or application-wide lock framework. Verify concurrent changed Apply requests using the same revision: at most one may commit a change.

## RES-04.04-05 — Atomic mutation and revision

A changed import is one business transaction and increments collection revision exactly once, regardless of row count. A successful no-op keeps revision and variable/collection mutation timestamps unchanged. Validation, stale revision, encryption, write, success-audit or commit failure must not leave partial business effects or increment revision. The exception for independently committed concurrent operations remains: a rejected request does not undo another request's work.

Transaction sequence: confirm session, target and revision; load existing data and compute exact differences; validate final logical collection capacity; delete obsolete rows, update changed values, insert new rows; increment revision and update collection timestamp once if changed; write one business-level success audit; commit. Use final-map limits rather than temporary intermediate totals. Reuse existing encryption, transaction and rollback discipline, not per-row public CRUD calls that independently bump revisions.

A successful import has at most one success audit event, not per-variable events. The proposed logical event is collection.import with actor/collection IDs, mode, before/after revisions, action counts and success outcome. No values, remarks, raw input, token or ciphertext. Audit schema and treatment of no-op success events must be reconciled with existing audit policy in the task; the approved requirement is at most one success event, mandatory for changed imports. Success audit commits with mutations; failure audit may be attempted after business rollback under the existing best-effort policy without committing partial effects.

Test 1,000 inserts, mixed changes, identical reimports, skipped-only inputs, final-limit rejection, concurrent applies, injected mid-write/encryption/audit failures and unchanged row identity/envelope/timestamps. Tests have not yet run.

## RES-04.04-06 — Bounded input and secret handling

| Limit | Confirmed maximum |
| --- | ---: |
| Import HTTP request body | 64 MiB |
| Decoded original dotenv input (UTF-8 bytes) | 8 MiB |
| Input assignments | 1,000 |
| One decoded value | 65,536 bytes |
| Final collection variables | 1,000 |
| Final collection aggregate value bytes | 1 MiB |
| Reported errors | 100 |

The larger HTTP limit applies only to Preview and Apply; existing routes retain their limits. JSON escaping can expand input substantially. Bound actual reads including chunked bodies, validate decoded input length independently, do not eagerly allocate the maximum, and cap error accumulation. These are hard ceilings, not measured memory or performance guarantees. Test peak memory, concurrent bounded requests, cancellation/timeouts and maximum payload handling before acceptance; do not silently relax storage or request limits. The precise resource/concurrency handling remains for task design.

Validate all incoming assignments, including skipped values, for syntax, encoding, duplicate keys and individual value limits. Validate count and aggregate bytes of the final map under the chosen mode, not the sum of both maps. Existing key and remark limits remain in force.

Browser reads a selected file locally and sends content through the same JSON endpoints as paste. Do not add multipart upload or temporary server files. Reject invalid UTF-8 rather than replacing bytes, preserve valid input bytes including CRLF and the initial BOM until parser handling. Keep uploaded input separate from any textarea normalization; test actual browser behavior and document paste limitations rather than claiming access to bytes lost before the application received them. Clear application-held input on cancel, completion, logout or detected session loss, without promising physical memory erasure.

Use Cache-Control: no-store on responses. Do not persist raw input or record request/response bodies, values, plaintext tokens, input digests or ciphertext in application/audit/proxy logs. Preview and Apply success responses contain metadata only. Maintain existing HTTPS guidance.

## RES-04.04-07 — API and failure semantics

Both routes require an enabled cookie session and existing Host/Origin checks. Access Token cannot authorize import. No separate upload, preview lookup/deletion or idempotency table. Both use UTF-8 JSON with explicit mode enum, strict fields and existing canonical ID/JSON validation rules.

| Method | Route |
| --- | --- |
| POST | /api/v1/collections/{id}/import/preview |
| POST | /api/v1/collections/{id}/import/apply |

Preview requires mode and content. Mode must be explicit in API requests, with merge_overwrite, merge_skip or replace_all accepted. Empty content is valid. Example successful response (synthetic):

```json
{
  "collectionId": 1,
  "revision": 11,
  "mode": "replace_all",
  "previewToken": "<opaque-preview-token>",
  "expiresAt": "2026-12-15T07:45:00Z",
  "hasChanges": true,
  "summary": {
    "added": 1, "updated": 1, "deleted": 1,
    "unchanged": 1, "skipped": 0, "retained": 0,
    "beforeCount": 3, "afterCount": 3
  },
  "items": [
    {"key": "APP_NAME", "action": "updated"},
    {"key": "DB_HOST", "action": "unchanged"},
    {"key": "DB_PORT", "action": "deleted"},
    {"key": "REDIS_HOST", "action": "added"}
  ]
}
```

No token on validation failure. The summary counts partition the union of keys; before and after counts reflect the respective collection states. Items use the six lowercase action names. The exact OpenAPI schema and deterministic item ordering are task deliverables.

Apply requires mode, content and previewToken; the expected revision comes from the authenticated token, not an independent client field. Validate request/authentication, token signature/expiry and all bindings, reparse input, enter write-protected transaction and recheck authorization/revision, recompute plan and final capacity, execute and commit. Only then return HTTP 200 and actual results:

```json
{
  "collectionId": 1,
  "revisionBefore": 11,
  "revisionAfter": 12,
  "changed": true,
  "summary": {
    "added": 1, "updated": 1, "deleted": 1,
    "unchanged": 1, "skipped": 0, "retained": 0,
    "beforeCount": 3, "afterCount": 3
  }
}
```

A valid no-op returns 200 with changed=false and equal revisions. No success response contains values. The following error categories/statuses are confirmed; uppercase identifiers are provisional examples, to be aligned with the existing lowercase error-code convention before implementation.

| HTTP | Proposed code | Meaning |
| --- | --- | --- |
| 400 | INVALID_REQUEST | Invalid JSON or request fields |
| 400 | INVALID_PREVIEW_TOKEN | Malformed token or bad signature |
| 401 | UNAUTHENTICATED | Missing/invalid session |
| 403 | FORBIDDEN | Origin or permission violation |
| 404 | COLLECTION_NOT_FOUND | Missing collection |
| 409 | PREVIEW_EXPIRED | Expired preview |
| 409 | PREVIEW_MISMATCH | Input/mode/target/user/session binding mismatch |
| 409 | REVISION_CONFLICT | Stale revision |
| 413 | PAYLOAD_TOO_LARGE | Request or decoded input exceeds cap |
| 422 | IMPORT_VALIDATION_FAILED | Invalid dotenv or input data |
| 422 | COLLECTION_LIMIT_EXCEEDED | Final collection exceeds limits |
| 500 | INTERNAL_ERROR | Internal encryption/database/other failure |

Validation diagnostics use fixed code/message, safe key if reliably identified, physical line number and first definition line for duplicate keys; include truncated when the report cap omits errors. Stop parsing if reliable record recovery is impossible; distinguish that from the report cap in the final contract. Never echo input or unvalidated candidate keys. Example detail: code DUPLICATE_KEY, key DB_HOST, line 5, firstDefinedLine 2. No secret fragments or raw driver errors.

Disable repeat clicks while Apply is pending. After a changed success, replay is a revision conflict (while other bindings remain valid). On timeout or transport loss, the client must treat outcome as unknown: refresh collection state, do not automatically retry with a new preview or claim rollback if commit status is unknown. A new preview requires fresh human confirmation. Restart invalidates preview tokens. No persistent idempotency ledger.

## Remaining task design and acceptance

Carry the seven confirmed decisions and RT01–RT07 into RES-04.06. Finalize exact lexer edges and serializer predicates from RES-04.03, error identifiers/schema and precedence, token encoding/size/time checks, audit field mapping and no-op policy, request memory/time safeguards, browser byte handling and fault/concurrency tests. These are open implementation details, not new owner-approved product choices. Resolve any conflict with confirmed decisions before coding. The current application is still Phase 03; no implementation or test execution is implied. Next: RES-04.05 Access Token and grant design.

## RES-04.06 task clarification

See the [Phase 04 task](../tasks/phase-04-dotenv-tokens-security.md) for owner-confirmed espt_ token format, independent signing/input/session keys, 2048-byte maximum, 900-second lifetime, lowercase errors, two import slots and route-specific timeout requirements. Implementation is still pending.
