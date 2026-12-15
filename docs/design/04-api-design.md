# API design

## Implemented surface

[Health contract](healthz.openapi.yaml). After successful configuration, database verification and migration, `GET /healthz` returns HTTP 200, `application/json`, `Cache-Control: no-store` and exactly `{"status":"ok"}`. This reports successful startup and HTTP availability. It does not probe the database per request. No environment, credential, path, version or stack details are returned.

GET and HEAD serve the embedded page, JS and CSS with explicit media types. Extensionless client paths fall back to the page. Missing assets, `/api`, unknown `/api/*` paths and children of `/healthz` return 404. Unsupported methods on the health or UI routes return 405. Timeouts in seconds are 5 for headers, 10 for reads, 15 for writes and 60 for idle connections.

## Phase 02 accounts

[Account contract](accounts.openapi.yaml). Account initialization runs before the listener. No Setup or registration endpoint. Send only same-origin JSON, without query strings. Requests with JSON bodies require application/json and a maximum of 4096 bytes. See [cookie and rate policy](05-security-design.md) and [proxy settings](07-configuration.md).

All account routes check Host against the configured HTTP or HTTPS authority, or loopback hosts when unset or empty. POST, PUT, PATCH and DELETE also require exactly one matching Origin, including the scheme and any non-default port. A mismatch returns 403. Forwarded headers cannot override either check. For example, use Host `192.168.180.200:18080` and Origin `http://192.168.180.200:18080` for that explicit HTTP deployment. Only configured HTTPS sets Secure on session creation and deletion. Public health and UI routes remain independent of this policy.

All routes except login require a valid session for an enabled user. Responses use no-store. User objects expose only id, username and enabled. Login and create return 200 with a user. List returns an array and me returns a user. Other successful mutations return 204. Failures on these operations use a code object, including 400 invalid_input, 401 invalid_credentials or invalid_session, 403 forbidden, 404 user_not_found, 409 username_taken, 429 rate_limited and 500 internal_error. Route and method mismatches use the standard HTTP 404/405 response.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | /api/v1/auth/login | Login |
| POST | /api/v1/auth/logout | End session |
| GET | /api/v1/auth/me | Current user |
| PUT | /api/v1/auth/password | Own password change |
| PUT | /api/v1/auth/username | Own username change |
| GET, POST | /api/v1/users | List/create users |
| PATCH, DELETE | /api/v1/users/{id} | Update/disable/delete ordinary user; protected account rules |
| POST | /api/v1/users/{id}/reset-password | Reset ordinary user password |

The `password` field on creation, self change and peer reset follows the [new-password policy](05-security-design.md#new-and-existing-passwords). Login and `currentPassword` retain the original credential bounds. Login failures use the same `invalid_credentials` response for unknown, disabled and incorrect credentials. Malformed input, including invalid UTF-8 and unpaired JSON surrogate escapes, returns `400 invalid_input`.

For authenticated edits, an invalid username returns `400 invalid_username`. Invalid new passwords return HTTP 400 with a fixed code for the first failed check. The codes are `password_bytes`, `password_encoding`, `password_control`, `password_length`, `password_blank`, `password_upper`, `password_lower` and `password_digit`. Diagnostics contain no submitted values.

Ordinary account actions exclude the current account and ID 1. PATCH accepts username, enabled or both. Self edits require currentPassword. Password changes revoke all affected sessions. No role or permission fields exist.

## Phase 03 workspace

[Core OpenAPI](core.openapi.yaml) defines all 15 operations, including required fields and response schemas. The existing Host, Origin, enabled cookie session and no-store rules apply. Authorization headers confer no rights. Send data only as UTF-8 JSON with application/json, up to 1 MiB. Reject unknown or repeated fields, null, wrong types, trailing JSON, malformed Unicode, noncanonical path IDs and empty patches. Omission preserves an editable field. An empty value or remark clears it. See the [domain constraints](01-domain-model.md#phase-03-invariants).

Only folder and collection lists accept queries. Use optional canonical unsigned decimal `limit` (1–200, default 100) and `offset` (default 0), each at most once. Ascending binary name then ID determines order. Continue until a short page. Pages are independent snapshots. Variable metadata and reveal-all use binary key then ID and return at most 1000 rows. There is no server-side value search. Empty lists return [].

Folder DELETE requires collectionCount and variableCount. Collection DELETE requires variableCount. A changed count or duplicate scoped name/key returns 409 conflict. Count matching cannot detect replacements of equal size. Bulk delete requires distinct IDs belonging to the addressed collection. Missing targets or out-of-scope IDs return 404 not_found. Other errors include 400 invalid_input or limit_exceeded, 401 invalid_session, 403 forbidden and 500 internal_error. Responses use a single code field. Reads, creates, copy and reveals return 200. Other successes return 204.

Single reveal requires purpose reveal, edit or copy. Collection reveal takes no body. Only these responses include values. Copy purpose records intent and cannot attest to a clipboard write.

| Method | Implemented path | Purpose |
| --- | --- | --- |
| GET, POST | /api/v1/folders | List/create |
| PATCH, DELETE | /api/v1/folders/{id} | Rename/delete |
| GET, POST | /api/v1/folders/{id}/collections | List/create |
| PATCH, DELETE | /api/v1/collections/{id} | Rename/move/delete |
| POST | /api/v1/collections/{id}/copy | Copy |
| GET, POST | /api/v1/collections/{id}/variables | Metadata list/create |
| PATCH | /api/v1/variables/{id} | Edit key/value/remark |
| POST | /api/v1/collections/{id}/variables/bulk-delete | Delete selected |
| POST | /api/v1/variables/{id}/reveal | Explicit plaintext fetch |
| POST | /api/v1/collections/{id}/reveal | Reveal all |

## Future API proposals

The two import routes below have an owner-confirmed pre-implementation contract in [RES-04.04](08-import-preview-design.md), which supersedes earlier generic import proposals where they differ. Exact OpenAPI schemas and error-code naming remain task deliverables. No Phase 04 route is implemented yet.

The owner-confirmed [RES-04.05 design](09-access-token-and-ip-whitelist-design.md) defines export authentication, token management lifecycle and runtime IP whitelist management. Exact management/recovery API schemas and route choices remain RES-04.06 work. Use Bearer access tokens only for scoped export. Keep secrets out of URLs and logs.

| Method | Proposed path | Purpose |
| --- | --- | --- |
| POST | /api/v1/collections/{id}/import/preview | Preview input |
| POST | /api/v1/collections/{id}/import/apply | Confirm import |
| GET | /api/v1/collections/{id}/export | Export one collection |
| GET, POST | /api/v1/tokens | List/create |
| PATCH, DELETE | /api/v1/tokens/{id} | Edit/inactive deletion; separate revoke contract pending |
| GET | /api/v1/activity | Paginated activity |

Export example (synthetic):
```sh
curl -fsS -H "Authorization: Bearer $ENV_TOKEN" https://env.example.com/api/v1/collections/1001/export -o .env
```

Scripts should write to a temporary file with restrictive permissions and replace the target only on success; never echo token or output to CI logs. Compose --env-file supplies interpolation; container environment injection depends on Compose configuration.

Metadata list excludes value. Reveal/copy fetch and export return Cache-Control: no-store. Serialize completely before sending success. Reject unauthenticated requests, expired/revoked tokens and grants outside scope. Never accept bearer token in query strings. Reject mixed session cookie and bearer credentials on export with HTTP 400; no authentication fallback.

Proposed error shape: code, message, requestId; no stack traces or secret fragments. Use 400/401/403/404/409/413/422/429 as applicable. Import preview binds to collection revision and input/mode; apply revalidates atomically; no plaintext persisted in preview storage. Exact payloads, pagination, size limits, token error disclosure and HTTP methods for protected edits remain to be specified.
