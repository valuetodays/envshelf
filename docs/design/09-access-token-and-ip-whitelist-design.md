# RES-04.05 — Confirmed Access Token, grants and IP whitelist design

Owner-confirmed on 2026-12-15: eight original decisions and the additional RES-04.05-02A. Baseline: `9f12a7a7cf17fa6acacf317a25bfa21107430d1b`. This record clarifies D03, D04, D06 and D08 and records the separately approved expansion of Phase 04 to global IP whitelist management. It is not an implementation authorization or an acceptance report. RES-04.03 and RES-04.04 remain binding.

## RES-04.05-01 — Identity and permission boundary

Access Token is an independent machine credential, not a long-lived user session. The only business operation it authorizes is GET /api/v1/collections/{id}/export, for a specifically granted collection. No listing, reveal, import, write, user, settings or token management rights. All enabled authenticated users have equal business permissions subject to existing protected-account rules. All may list token metadata, create tokens, edit and revoke them. No owner_id, RBAC or personal/team token distinction.

The token survives creator rename, password change, logout, session expiry, disable and deletion. Creator identity is historical audit data only. Offboarding requires explicit revocation of credentials the departing person may hold. No one, including the creator, can retrieve a token's plaintext after creation.

## RES-04.05-02 — Database model

Add migration 004; do not change previously published migrations or existing user, session, collection, variable or encryption data. Follow STRICT tables, bound SQL, foreign keys, UTC Unix milliseconds and immutable, non-reused positive AUTOINCREMENT entity IDs.

| Table | Field | Requirement |
| --- | --- | --- |
| access_tokens | id | INTEGER PK AUTOINCREMENT |
| access_tokens | name | TEXT globally unique, binary case-sensitive |
| access_tokens | token_hash | unique BLOB, exactly 32 bytes |
| access_tokens | expires_at | nullable INTEGER; null means never expires |
| access_tokens | revoked_at | nullable INTEGER |
| access_tokens | created_at, updated_at | INTEGER |
| access_token_grants | token_id | FK access_tokens ON DELETE CASCADE |
| access_token_grants | collection_id | FK collections ON DELETE CASCADE |
| access_token_grants | created_at | INTEGER |

Grant primary key is (token_id, collection_id). Token name: 1–128 Unicode code points, at most 512 UTF-8 bytes, not blank, no control characters. Revoked names remain reserved until deletion. Status derived dynamically: Revoked if revoked_at exists; otherwise Expired when current UTC time is at or beyond expires_at; otherwise Active. No status, owner, creator, permissions, last_used_at, usage_count or plaintext column. Additional whitelist and audit schema changes below also belong to migration 004. Exact constraints, indexes and legacy audit backfill are task deliverables.

## RES-04.05-02A — Global runtime IP whitelist

The owner requested a whitelist and explicitly required Web configuration to accommodate newly deployed applications without restarting EnvShelf. This supersedes the initial static environment-variable whitelist proposal.

### Runtime policy

- Settings -> Security: enable/disable switch, add/edit/remove allowed IP or CIDR entries, display effective current client IP, save explicitly. Default disabled; retain the list when disabled. Support IPv4 and IPv6 single addresses and networks.
- Persist enabled state and list in SQLite. Proposed approved logical system_settings keys: security.ip_whitelist.enabled (boolean) and security.ip_whitelist.entries (JSON array). Save together transactionally. No general-purpose settings framework.
- All enabled logged-in users may manage the whitelist; no additional role. Check enabled session, Host and Origin on settings writes. Successful save takes effect immediately without restart; restart retains it. Requests admitted before a policy change need not be retroactively interrupted.
- Reject enabling with empty list, malformed IP/CIDR, duplicates, or a resulting enabled policy excluding the current authenticated request's effective client IP. Validate on backend, not only in UI. Failed save preserves previous policy. A successful mutation includes its audit in the transaction.
- When enabled, check every HTTP request, before authentication and business processing: UI, static assets, login, account/core/import/export/token/security APIs, healthz and unknown routes. No implicit loopback or health exception. Nonmatching requests get 403. A matching address confers no authentication or collection access. Include health probes in deployment rules. When disabled no IP restriction.

### Proxy trust boundary

Use TCP peer IP unless that peer is explicitly trusted by deployment configuration ENVSHELF_TRUSTED_PROXIES (optional, startup validated, change requires restart). Trusted proxy must sanitize and set the chosen client-IP header. By default or in strict mode ignore headers from untrusted peers. SEC-002 explicitly permits a configured header-only mode with deployment-managed trust and a startup warning; see [configuration](07-configuration.md#trusted-single-hop-proxy). Never interpret a forwarded chain. Do not let forwarded headers change existing Host, Origin or Secure-cookie decisions. Protect backend reachability and proxy configuration; use HTTPS for production.

The exact accepted header, single-hop/multi-hop policy, strict parsing, missing/malformed header failure handling, mapped IPv4/IPv6 normalization and canonical duplicate detection remain RES-04.06 details. Do not silently allow proxy IP as a substitute for an unknown client when whitelist enforcement depends on the forwarded address. Validate direct, proxy, spoofing, malformed headers, container/NAT and real health probe scenarios. Bound entry counts/lengths and request sizes in the task.

### Recovery

Provide local offline command:

```sh
envshelf security disable-ip-whitelist
```

Stop all service instances; use existing data directory, original master key and current schema. Follow existing key-verified offline recovery discipline: no database creation, migration, key bypass or direct editing required. Disable only the switch, retain entries, record operator recovery audit atomically, restart normally. No Web bypass or remote recovery endpoint.

Test concurrent settings updates and policy publication so requests after a committed update cannot see stale policy; specify exact concurrency mechanism and API in RES-04.06. Test rejection of self-lockout, all failure rollback, persistence, wrong-key recovery, and health checks. No per-token whitelist, blacklist, hot proxy trust reload or additional security roles.

## RES-04.05-03 — Credential generation and storage

Opaque credential: literal esat_ prefix plus 43 unpadded Base64URL characters encoding 32 bytes from crypto/rand (48 ASCII characters total, 256 bits of entropy). No JWT, password hash or extra crypto dependency. Hash full canonical credential with SHA-256 and persist only its 32-byte digest with unique index. Handle generation/insert errors without disclosure; exact format/canonical decoding and collision handling belong to task.

Return plaintext only in successful creation response, after atomic commit. Never include plaintext or digest in later list/detail/update responses, logs, audit, URLs, persistent browser storage or database plaintext. Discard application-held token on dialog close/logout/session loss; no physical memory or clipboard erasure guarantee. Lost creation response cannot be recovered; create replacement and revoke old. Use HTTPS and Authorization Bearer only for machine export.

## RES-04.05-04 — Explicit grants

One token may grant many collections and one collection may have many tokens. Each export addresses one collection ID. Creation and grant editing accept the complete desired collectionIds set. Diff and apply atomically, preserving created_at of unchanged grants. Zero grants allowed and confer no export rights. No implicit global, folder, wildcard or inherited access.

Rename/move, variable changes and import preserve grants. Copy/new collection gets no grant; deleting collection or parent folder cascades grants. Recreating the same name does not restore authorization. A folder checkbox is merely bulk selection of current explicit collection IDs. Subsequent requests use committed grants with no cache; already admitted in-flight requests may complete.

## RES-04.05-05 — Lifecycle

Default UI expiry 90 days; choices 7, 30, 90, 365 days, custom absolute expiry and never. Persist absolute UTC timestamp, not duration. Reject invalid expiry input; define exact UI date/time conversion and API validation in task. Active tokens allow expiry shortening, extension or clearing to never. Expired and revoked credentials cannot be reactivated. Revoke is irreversible; expired tokens can also be revoked. Names may be edited in all states. Grants may be edited only while Active (confirmed in RES-04.05-07).

Revoke retains metadata and grants, sets revoked_at, and stops future authorization. Only Expired or Revoked tokens may be permanently deleted; cascade grants, preserve audit snapshots. ID and secret are immutable. Changed updates set updated_at; no background expiry job. No automatic rotation or in-place regeneration. Manual rotation: create distinct new token with intended grants, deploy and verify it, revoke old token, optionally delete inactive record. Handle clock rollback semantics, expiry boundary and concurrent lifecycle mutations in task without allowing expired tokens to regain validity via editing.

## RES-04.05-06 — Export endpoint and authorization

GET /api/v1/collections/{id}/export is shared by browser Download, Copy All and machine clients. Same Compatible Dotenv serializer and bytes per confirmed RES-04.03. No format option or multi-collection response. Check IP policy and Host first. Accept enabled cookie session OR Bearer credential, never both. Mixed credentials return 400, absent or invalid/expired/revoked credential 401; no authentication fallback. Reject bearer query credentials. Bearer is not a session and is never sufficient for other routes.

After authenticating, a user may export any existing collection. Token must have exact grant, with missing and ungranted target both returning 403 to avoid existence disclosure. User missing target returns 404. IP policy rejection returns 403. Check credential and grants in the same consistent database transaction view as variable read, decryption, complete compatibility validation and serialization, and success audit. Commit before sending any success headers/body; no partial dotenv on server processing failure. Network interruption can still truncate delivery. Return 422 safe incompatible-key diagnostics; 500 on internal failure. No credential/grant/decrypted-value/export cache. Revocation/grant change applies to subsequent requests, not bytes already sent.

Success: HTTP 200, Content-Type text/plain; charset=utf-8, Cache-Control no-store, Content-Disposition attachment; filename="collection-{id}.env". Empty collection: 200 with zero bytes. Stable numeric filename independent of names. Errors contain no values, credentials, raw request or driver errors. Exact lowercase error codes, header validation, status precedence and OpenAPI remain task deliverables.

Synthetic deployment example (protect ENV_TOKEN and do not enable shell tracing):

```sh
(
    set -e
    umask 077
    TMP_FILE=$(mktemp .env.tmp.XXXXXX)
    trap 'rm -f -- "$TMP_FILE"' EXIT
    curl --fail --silent --show-error \
        -H "Authorization: Bearer ${ENV_TOKEN}" \
        https://env.example.com/api/v1/collections/1001/export \
        -o "$TMP_FILE"
    mv -f -- "$TMP_FILE" .env
)
```

Use same-directory temporary file and replace only after successful complete download. Protect process arguments, CI secrets and logs as appropriate. Do not claim application can erase downstream exported data.

## RES-04.05-07 — Token management UI

Settings -> Access Tokens, global management, alongside Settings -> Security. Existing English i18n, Vue 3 and Naive UI; defer global UX refactor to Phase 06. List metadata: ID, name, computed status, collection count, created/updated/expiry/revocation time; state filter, detail and loading/empty/error states. Never display digest. Create dialog: name, expiration options and folder-grouped explicit grant selection; allow zero grants with warning. Show creation plaintext once and explicit copy with actual clipboard success handling; warn to save securely, clear references on close.

| Operation | Active | Expired | Revoked |
| --- | --- | --- | --- |
| View metadata/details | yes | yes | yes |
| Rename | yes | yes | yes |
| Edit grants/expiry | yes | no | no |
| Revoke | yes | yes | no |
| Permanently delete | no | yes | yes |
| Retrieve secret | no | no | no |

Confirm revocation and permanent deletion. Details offer per-granted-collection export command copy using deployed Origin, stable ID and ENV_TOKEN placeholder, never real credential. Include safe temporary-file guidance for production. No usage charts, automatic rotation or per-token IP rules. Management routes use enabled cookie session and existing Host/Origin checks. Exact route separation for revoke vs permanent deletion, request schemas, concurrency, pagination and limits remain task deliverables; older DELETE-as-revoke proposal is not the final contract.

## RES-04.05-08 — Audit, security and failures

Extend existing activity_events model: explicit actor type user or access_token for business operations; actor ID/name are historical snapshots, not cascading FKs. Preserve existing system, anonymous and operator event meanings, all historic records and timestamps. Add effective client IP for new applicable HTTP events, derived from the same trusted-proxy resolver; offline operator has no client IP. Exact schema, backfill of existing actor types and nullable fields require review in RES-04.06. Migration 002 currently has nullable actor_id and required actor_name; migration 003 adds target_type and affected. Do not blindly mark every historical event as user.

| Event | Meaning |
| --- | --- |
| access_token.create | Create credential and grants |
| access_token.update | Change name, expiry or grants |
| access_token.revoke | Revoke |
| access_token.delete | Delete inactive token |
| collection.export | Export authorized collection |
| collection.import | See RES-04.04 |
| security.ip_whitelist.update | Runtime policy change |
| security.ip_whitelist.recover | Offline operator disable |

Record actor snapshot, action, target ID/type, time, safe outcome, effective source IP when applicable and relevant affected count. Preserve audit on actor/target deletion and rename. No token plaintext/digest, passwords, values, remarks, raw dotenv, headers, cookies, preview tokens, ciphertext or request/response bodies. Do not expand target-name disclosure beyond confirmed policy. Keep diagnostics fixed and bounded.

Success audit is mandatory before sensitive export disclosure; if it fails or transaction cannot commit, return generic 500 with no dotenv. Changed token and settings operations and their success audits commit together. Audit indicates service authorization/preparation, not receipt, disk write or clipboard success. Authenticated denied grant, authenticated incompatibility and decryption failures get safe best-effort failure audit after rollback; no guarantee when storage is unavailable. Do not create business audit rows for random invalid/expired/revoked credential attempts, IP denials or malformed requests merely because they arrive. Avoid unauthenticated disk-amplification attacks. Future bounded operational security logs may be considered separately.

Phase 04 produces audit events; activity viewer, query/filter/pagination, retention/cleanup and backup/restore remain Phase 05. No historical deletion as a side effect of token management.

## Remaining gate

RES-04.05 is complete as a confirmed design record. RES-04.06 must specify exact OpenAPI, migration, actor mapping, lifecycle boundaries, trusted proxy/IP policy, resource limits and test matrix, together with unresolved parser/serializer and import mechanics. Include independent acceptance of whitelist UI, current-IP guard, trusted-proxy spoof prevention, runtime persistence and offline recovery, and full credential/grant/expiry/rotation/export/audit tests. Preserve existing Phase 03 acceptance and data. No implementation, migration execution or new tests are claimed; require approved task and explicit owner implementation authorization.

## RES-04.06 task clarification

See the [Phase 04 task](../tasks/phase-04-dotenv-tokens-security.md) for owner-confirmed token revision, cascade revision updates, management API separation and limits, single-hop X-Real-IP protocol, whitelist revision and immutable snapshot publication. These supplement the earlier design; implementation is still pending.
