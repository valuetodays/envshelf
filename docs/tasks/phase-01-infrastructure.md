# Phase 01 — Infrastructure Foundation

Status: authorized for implementation; owner acceptance pending.
Scope: Phase 01 only. Gate: AC01, with the detailed criteria below.

## 1. Context and authority

Repository: https://github.com/valuetodays/envshelf

Read AGENTS.md, README.md, PROGRESS.md, all product, design and testing documents, and the development roadmap before changing files. Inspect actual Git HEAD and working tree. D01–D10 are confirmed; do not change them. Resolve phase-specific design details consistently with those decisions, document them, and flag any conflict requiring owner approval. Do not start Phase 02.

## 2. Objectives and stack

Provide a runnable, testable, independently deployable foundation: native executable, Docker, embedded UI, SQLite persistence and migrations, reversible AES-256-GCM encryption, mandatory master key and persistent verification, HTTP health check, graceful shutdown, automated tests and CI.

Use Go (module github.com/valuetodays/envshelf), net/http, database/sql, modernc.org/sqlite, Vue 3, TypeScript, Vite, Naive UI, Vue I18n, Lucide, Docker and GitHub Actions. Verify supported stable versions, pin toolchains/dependencies, commit lockfiles, and document selection. No ORM, Redis, external database or unnecessary backend framework. No Go, Node.js or npm needed at runtime.

## 3. Project structure

Suggested layout: root go.mod/go.sum; backend/cmd/envshelf; backend/internal/{config,storage,crypto,httpapi,webui}; frontend; deploy; docs; .github/workflows. Adjust only as necessary for Go package boundaries and embedding; document significant deviations. No empty packages for future features or premature abstractions.

## 4. Configuration

| Variable | Purpose |
| --- | --- |
| ENVSHELF_MASTER_KEY | Base64-encoded 32-byte key |
| ENVSHELF_MASTER_KEY_FILE | Alternative file containing the encoded key |
| ENVSHELF_DATA_DIR | Persistent data directory |
| ENVSHELF_LISTEN_ADDR | HTTP listen address |

Master key mandatory; reject absent, malformed, wrong-length and simultaneously specified key/file inputs. No default or automatic key. Never print key or include real keys in samples. Document defaults, precedence, portable paths and deployment exposure. Validate configuration before listening. Generate example keys with cryptographically secure randomness only.

## 5. SQLite infrastructure

Use database/sql and modernc.org/sqlite; database file envshelf.db. Implement initialization, lifecycle, foreign keys on every connection, appropriate busy timeout/connection settings, transactions, versioned SQL migrations and migration history. Handle migration failures; migrations transactional where applicable. Only Phase 01 metadata tables (schema_migrations and system_metadata); no business tables. Test initialization, reopening, idempotency, rollback and persistence.

## 6. Encryption

Use Go standard library AES-256-GCM, 32-byte key, fresh crypto/rand nonce each encryption, versioned envelope and authenticated associated data (AAD). Document envelope format, authentication failure handling and boundaries. No custom cipher, plaintext secret persistence or rotation.

Tests: normal, empty, Unicode, multiline, special characters, different ciphertext for repeated plaintext, wrong key, modified ciphertext, modified nonce, wrong AAD, invalid envelope, unsupported version.

## 7. Master key verification

On first database cryptographic initialization create a persistent authenticated encrypted verification record. On subsequent startup authenticate it; reject wrong key, corruption, and unexpected missing verifier in an existing initialized database. Do not silently regenerate or overwrite the verifier. Distinguish crypto initialization from future user setup.

Document and test how new databases are distinguished from existing ones, transaction/crash behavior and failure recovery. A wrong key must not mutate existing data or apply migrations before verification. Ensure fresh initialization is atomic or has a demonstrably safe recovery path. Never expose verifier plaintext or secrets in logs. Test all failure cases.

## 8. HTTP server

GET /healthz returns HTTP 200 and JSON {"status":"ok"} after required initialization succeeds. Do not expose keys, paths, credentials, environment variables or stack traces. Configure appropriate timeouts and graceful shutdown; sanitized startup errors and nonzero exit codes. API paths must not be swallowed by SPA fallback.

## 9. CLI

Implement only:
```sh
envshelf serve
envshelf version
envshelf --help
```

Windows executable envshelf.exe. No backup, restore or user-management commands yet.

## 10. Frontend

Initialize Vue 3 + TypeScript + Vite + Naive UI + Vue I18n + Lucide. Minimal English infrastructure page: name, description, version if a defined interface exists, backend connectivity status and under-development indication. All UI strings use translation keys. No login, setup, collection, settings or token pages. Keep design simple.

## 11. Embedded UI and build

Go embed packages built frontend; final executable serves it without Node. Correct static content types, API routes excluded from SPA fallback, production build fails if assets are missing. Clean-checkout build instructions must include frontend-first build order and generated asset tracking policy. Do not require generated assets committed merely to bypass the build process.

## 12. Docker

Multi-stage Dockerfile, .dockerignore, Compose example, persistent volume, mandatory master key, non-root runtime user, health check and graceful shutdown. Minimal runtime image without compilers or Node tooling. Test persistence after recreation when Docker is available. Document volume permissions, port binding and HTTPS reverse proxy recommendation.

## 13. Automated tests

Go unit/integration tests for all foundation behavior; frontend lockfile install, type checking and production build. Provide reproducible commands for formatting, go vet, go test, race detection where supported, frontend validation, native build, Docker build and runtime smoke. Clearly distinguish executed from unexecuted tests. Never weaken tests to pass.

## 14. CI

GitHub Actions verifies Go formatting, vet, tests, frontend lockfile install/type check/build and embedded executable build, using documented build order and pinned toolchains. Include Linux and Windows where practical. No automatic production deployment or release publishing.

## 15. Acceptance criteria

| ID | Required evidence |
| --- | --- |
| P01-AC01 | Clean checkout build succeeds |
| P01-AC02 | Starts with valid key |
| P01-AC03 | Rejects missing key |
| P01-AC04 | Rejects malformed or wrong-length key and ambiguous key/file config |
| P01-AC05 | Rejects incorrect key against existing DB; rejects corrupt/missing verifier without rewriting existing data |
| P01-AC06 | SQLite data persists across restarts |
| P01-AC07 | Migration success, idempotency and rollback verified |
| P01-AC08 | AES-256-GCM exact round-trip including edge cases |
| P01-AC09 | Tampered ciphertext/nonce, wrong AAD and invalid envelope rejected |
| P01-AC10 | Healthy GET /healthz returns HTTP 200 with safe JSON |
| P01-AC11 | Embedded UI accessible; static assets and API fallback correct |
| P01-AC12 | Native executable runs without Node.js |
| P01-AC13 | Docker image builds/runs and recreation persistence verified when available |
| P01-AC14 | Applicable automated tests pass |
| P01-AC15 | No real secrets committed or logged |

Record command, actual result and evidence for each; mark unsupported/unexecuted checks explicitly. Docker unavailable is a verification gap, not a passing test. Do not mark Phase 01 owner-accepted.

## 16. Documentation

Update architecture, configuration, database, security, API and testing documentation to reflect actual implementation. README includes exact dev/build/deploy commands. PROGRESS.md includes status, tests and evidence, remaining limitations, owner verification requirements. Resource goals remain provisional until measured; do not claim performance results without measurement.

## 17. Out of scope

User setup, login/session, user management, folders, collections, variables, tokens, dotenv import/export, activity log, backup/restore, key rotation, and all Phase 02+ business functionality. No unrelated features.

## 18. Handoff

Report original HEAD, implementation summary, files, design decisions, dependency/toolchain versions, exact commands and actual test/build/Docker results, acceptance matrix, limitations, owner verification commands, final commit SHA. Commit completed Phase 01 changes; stop before Phase 02. Do not overwrite unrelated work or force-push.

The implementation report is not owner acceptance. The owner runs independent verification and the reviewer checks evidence before the next phase is authorized.
