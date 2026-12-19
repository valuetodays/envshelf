# System architecture

## Implemented through Phase 03

Browser → same-origin HTTP(S) → Go net/http → local SQLite. The single runtime process needs its data directory and deployment key. A reverse proxy can terminate HTTPS. See [configuration](07-configuration.md), [database](03-database-design.md) and [build instructions](../../README.md).

- `backend/cmd/envshelf` implements `serve`, `version`, `--help` and offline `user reset-password --id 1`. Exit codes are 0 for success, 1 for startup/server failure and 2 for usage errors. Startup validates settings and completes database initialization before binding TCP. The HTTP server drains on interrupt or SIGTERM for up to ten seconds before closing connections. Database close follows HTTP shutdown.
- `backend/internal` contains config, storage with embedded SQL, crypto, auth, core, httpapi and webui. The latter embeds Vite output inside its package and the shared development version from `version.txt`. Explicit embed patterns require HTML, JS and CSS. The Vue source imports the same version at build time. No additional version endpoint.
- `frontend` provides the collection workspace, English sign-in, account, user management and status views with same-origin health checks. `deploy` contains a multi-stage image, Compose example and disposable smoke tests. CI checks Linux and Windows, with race and Docker checks on Linux. There is no deployment or publishing workflow.
- Later phases may add business modules and operations described in the [roadmap](../roadmap/01-development-roadmap.md). Those proposals are outside the implemented surface.

The HTTP adapter parses bounded input and enters `auth.Service.Authorized`. One immediate SQLite transaction checks the session, loads the enabled actor and supplies a UTC millisecond timestamp to `core.Tx`. The operation and its audit write run under a savepoint. Only a committed result reaches the HTTP encoder. No second connection or nested transaction is needed. API integration tests exercise core through this boundary.

## Version selection and maintenance

Checked 2026-12-14 against the [Go downloads](https://go.dev/dl/), [Go support policy](https://go.dev/doc/devel/release), [Node release schedule](https://nodejs.org/en/about/previous-releases), [Node distribution](https://nodejs.org/dist/v24.24.0/), [driver metadata](https://pkg.go.dev/modernc.org/sqlite), [Vite requirements](https://vite.dev/guide/) and npm registry package metadata. Stable pins match the lockfiles. Go 1.26 is a supported line compatible with the driver. Node 24 LTS supplies the selected npm. TypeScript 6 is a deliberate stable compiler choice for the Vue type checker.

| Component | Role and license | Maintenance |
| --- | --- | --- |
| Go 1.26.12, modernc.org/sqlite v1.64.0 | BSD-3-Clause toolchain and pure Go SQLite driver, SQLite core in the public domain | Update supported patch levels and the driver's matching libc together. Verify go.sum, test migrations, restarts and race builds. |
| Node 24.24.0, npm 11.21.3 | Build only, MIT and Artistic-2.0 respectively, with bundled third-party notices | Match .node-version, package.json, Docker and CI. |
| Vue 3.5.47, Naive UI 2.45.3, Vue I18n 11.5.0 | MIT, reactive UI, accessible components and English translations | Review browser output, peer compatibility and translations together. |
| @lucide/vue 1.91.0 | ISC package for icons, retain included icon notices | Use the maintained Vue package. Check imported icons after upgrades. |
| TypeScript 6.0.3, vue-tsc 3.4.1 | Apache-2.0 compiler and MIT Vue type checker | Upgrade together and rerun type checks. |
| Vite 8.4.3, @vitejs/plugin-vue 6.1.1 | MIT production bundler and Vue SFC compiler integration | Recheck Node support, lockfile platform packages and embedded asset paths. |
| Alpine 3.24.4, Node and Go build images | Minimal non-root runtime and isolated builders, mixed licenses including BusyBox GPL-2.0 | Refresh manifest digests and security fixes, review notices and source obligations before redistribution. |
| actions/checkout 7.0.1, setup-node 7.2.0, setup-go 7.1.0 | MIT, CI checkout and tool installation | Review full commit pins and runner compatibility before updating. |

Phase 02 adds golang.org/x/crypto v0.61.0 for password hashing (originally Argon2id; SEC-003 uses bcrypt from the same pinned module) and golang.org/x/term v0.49.0 for portable hidden terminal input. Both require golang.org/x/sys v0.51.0 (previously v0.49.0). All three use BSD-3-Clause. The Linux recovery test directly imports the already pinned x/sys/unix package to inspect terminal echo flags. Keep it aligned with x/term when updating Go modules. Review security updates together and rerun password and terminal tests on supported hosts. Playwright Core 1.66.0 (Apache-2.0) drives installed Chrome in development tests only. Keep browser compatibility under review when upgrading. No browser ships in the service.

Commit go.mod, go.sum and frontend/package-lock.json. Review transitive licenses and security updates with each refresh. No ORM or external runtime service.

## Provisional engineering targets
One container, zero external services, one data directory; idle RSS <=30 MiB, routine RSS <=64 MiB, image <=50 MiB, binary <=30 MiB, startup <=2 s. These are unmeasured goals, not guarantees. Target Linux/Windows/macOS, AMD64/ARM64 where build and execution are verified.

Measurement methodology remains open. Refer to the [verification report](../testing/phase-01-report.md) for actual platform coverage.
