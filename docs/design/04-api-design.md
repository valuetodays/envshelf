# API design (draft)

Versioned same-origin REST API; final machine-readable OpenAPI contract before implementing each phase. Cookie session for UI; Bearer access token only for scoped export. All other resource routes reject machine tokens. No secret values in URLs or logs.

| Method | Proposed path | Purpose |
| --- | --- | --- |
| GET | /api/v1/setup/status | Initialization status |
| POST | /api/v1/setup | Create first user (one time) |
| POST | /api/v1/auth/login | Login |
| POST | /api/v1/auth/logout | End session |
| GET | /api/v1/auth/me | Current user |
| PUT | /api/v1/auth/password | Own password change |
| GET, POST | /api/v1/users | List/create users |
| PATCH, DELETE | /api/v1/users/{id} | Update/disable/delete ordinary user; protected account rules |
| POST | /api/v1/users/{id}/reset-password | Reset ordinary user password |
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
| POST | /api/v1/collections/{id}/import/preview | Preview input |
| POST | /api/v1/collections/{id}/import/apply | Confirm import |
| GET | /api/v1/collections/{id}/export | Export one collection |
| GET, POST | /api/v1/tokens | List/create |
| PATCH, DELETE | /api/v1/tokens/{id} | Edit grants/revoke |
| GET | /api/v1/activity | Paginated activity |
| GET | /healthz | Minimal health status |

Export example (synthetic):
```sh
curl -fsS -H "Authorization: Bearer $ENV_TOKEN" https://env.example.com/api/v1/collections/1001/export -o .env
```

Scripts should write to a temporary file with restrictive permissions and replace the target only on success; never echo token or output to CI logs. Compose --env-file supplies interpolation; container environment injection depends on Compose configuration.

Metadata list excludes value. Reveal/copy fetch and export return Cache-Control: no-store. Serialize completely before sending success. Reject unauthenticated requests, expired/revoked tokens and grants outside scope. Never accept bearer token in query strings. If both cookie and bearer supplied, use unambiguous rules (proposal: reject mixed credentials on export).

Proposed error shape: code, message, requestId; no stack traces or secret fragments. Use 400/401/403/404/409/413/422/429 as applicable. Import preview binds to collection revision and input/mode; apply revalidates atomically; no plaintext persisted in preview storage. Exact payloads, pagination, size limits, token error disclosure and HTTP methods for protected edits remain to be specified.
