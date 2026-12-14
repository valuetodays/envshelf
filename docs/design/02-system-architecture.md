# System architecture (design proposal)

Browser -> same-origin HTTP(S) -> Go application -> local SQLite.
The executable embeds the built Vue UI. A reverse proxy can terminate HTTPS. No external runtime dependencies.

## Stack
Go net/http, database/sql, modernc.org/sqlite (pure Go), versioned SQL migrations, AES-256-GCM, Argon2id, server-side sessions with HttpOnly cookies. Vue 3, TypeScript, Vite, Naive UI, Vue I18n, Lucide. OpenAPI 3. GitHub Actions for CI and release.

## Proposed source layout
- backend/cmd/envshelf: serve, version, user reset-password, backup, restore.
- backend/internal: config, storage/migrations, auth, crypto, collections, dotenv, tokens, audit, httpapi, backup.
- frontend: UI, typed API client, locales and tests.
- deploy: Dockerfile/Compose/examples.
- docs: product, design, tests and roadmap.

Use one Go module github.com/valuetodays/envshelf (module root/build embedding layout to be validated in Phase 01). Build frontend before embedding; development may run Vite proxy. Keep modules small; no ORM.

## Proposed configuration
Use ENVSHELF_ prefix consistently. ENVSHELF_MASTER_KEY: Base64 of exactly 32 random bytes, mandatory; optional ENVSHELF_MASTER_KEY_FILE reads the same encoding from a file; reject ambiguous dual specification. Earlier MASTER_KEY examples were illustrative. ENVSHELF_DATA_DIR, ENVSHELF_LISTEN_ADDR and public origin settings to be specified in Phase 01. Never include real keys in samples. Bind host exposure deliberately; production requires HTTPS.

## Provisional engineering targets
One container, zero external services, one data directory; idle RSS <=30 MiB, routine RSS <=64 MiB, image <=50 MiB, binary <=30 MiB, startup <=2 s. These are unmeasured goals, not guarantees. Target Linux/Windows/macOS, AMD64/ARM64 where build and execution are verified.

## Open implementation decisions
Go/Node supported versions and lockfiles; exact build/module layout; config names/defaults and proxy trust policy; SQLite connection/busy settings; platform test matrix; resource measurement method. Do not select versions based on guesses; verify support during implementation.
