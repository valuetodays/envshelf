# API design

## Implemented surface

[Health contract](healthz.openapi.yaml). After successful configuration, database verification and migration, `GET /healthz` returns HTTP 200, `application/json`, `Cache-Control: no-store` and exactly `{"status":"ok"}`. This reports successful startup and HTTP availability. It does not probe the database per request. No environment, credential, path, version or stack details are returned.

GET and HEAD serve the embedded page, JS and CSS with explicit media types. Extensionless client paths fall back to the page. Missing assets, `/api`, `/api/*` and children of `/healthz` return 404. Unsupported methods on the health or UI routes return 405. No business API is registered. Timeouts in seconds are 5 for headers, 10 for reads, 15 for writes and 60 for idle connections.

## Future API proposals

Account initialization is performed only at service startup; no Setup endpoints.

Versioned same-origin REST API; final machine-readable OpenAPI contract before implementing each phase. Cookie session for UI; Bearer access token only for scoped export. All other resource routes reject machine tokens. No secret values in URLs or logs.

| Method | Proposed path | Purpose |
| --- | --- | --- |
| POST | /api/v1/auth/login | Login |
| POST | /api/v1/auth/logout | End session |
| GET | /api/v1/auth/me | Current user |
| PUT | /api/v1/auth/password | Own password change |
| PUT | /api/v1/auth/username | Own username change (proposed path) |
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

Export example (synthetic):
```sh
curl -fsS -H "Authorization: Bearer $ENV_TOKEN" https://env.example.com/api/v1/collections/1001/export -o .env
```

Scripts should write to a temporary file with restrictive permissions and replace the target only on success; never echo token or output to CI logs. Compose --env-file supplies interpolation; container environment injection depends on Compose configuration.

Metadata list excludes value. Reveal/copy fetch and export return Cache-Control: no-store. Serialize completely before sending success. Reject unauthenticated requests, expired/revoked tokens and grants outside scope. Never accept bearer token in query strings. If both cookie and bearer supplied, use unambiguous rules (proposal: reject mixed credentials on export).

Proposed error shape: code, message, requestId; no stack traces or secret fragments. Use 400/401/403/404/409/413/422/429 as applicable. Import preview binds to collection revision and input/mode; apply revalidates atomically; no plaintext persisted in preview storage. Exact payloads, pagination, size limits, token error disclosure and HTTP methods for protected edits remain to be specified.
