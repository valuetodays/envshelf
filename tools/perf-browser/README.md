# EnvShelf external browser driver — PERF-01.01–02

This standalone development tool is not part of the EnvShelf production image. It provides a read-only probe and a single sign-in/session/sign-out cycle using real Chromium. Neither command creates project data, runs load, or queries a metrics endpoint.

## Two-machine arrangement

For measured workloads, run the browser driver on a dedicated Windows or Linux machine and EnvShelf on a different machine, with synchronized UTC clocks. Observe only EnvShelf resources in Prometheus/Grafana. Local and CI loopback fixtures validate correctness, not resource performance. Never use an unapproved target or a real secret in a fixture.

## Setup (Windows or Ubuntu)

Use the repository's pinned Node.js 24.24.0 and npm 11.21.3. From the repository root:

```sh
cd tools/perf-browser
npm ci
npx playwright-core install chromium
```

On Ubuntu, install required browser OS libraries if missing: `npx playwright-core install --with-deps chromium`. This uses system package management and may require administrator privileges. The tool runs the matching Playwright-managed Chromium by default. Alternatively, use an already installed Google Chrome with `--channel chrome`. No browser window needs to be opened manually; headed mode on Linux requires an available graphical display.

## One-command probe

Replace the example with the exact, explicitly authorized test instance root origin (including the final scheme and port). No default URL is embedded.

```sh
npm run probe -- --target https://test.example.com
```

Visible browser for debugging:

```sh
npm run probe -- --target https://test.example.com --headed --channel chrome
```

`ENVSHELF_PERF_TARGET` is an alternative to `--target`; the argument takes precedence. `--timeout-ms` bounds individual launch/navigation/visibility phases (1000–60000 ms; default 15000). HTTP and HTTPS root origins are supported; no credentials, paths, query, or fragment. HTTPS certificate validation stays enabled. A cross-origin redirected final page is rejected; specify the canonical URL. The probe blocks intercepted non-read and cross-origin requests and WebSockets, and disables service workers/downloads. Browser redirect hops may still be requested before final-origin rejection; this is not an egress firewall or a sandbox for untrusted web pages. No credentials or persistent browser state are supplied. Request interception disables normal browser caching, so this probe's timing is **not** a workload baseline.

The CLI emits JSON START and END records with a run ID, UTC timestamps, monotonic elapsed milliseconds, PASS/FAIL, and a fixed diagnostic code. No page bodies, URLs, credentials, browser exception messages, or persistent artifacts are recorded. Invalid configuration exits nonzero with a fixed ERROR code; failed probes also exit nonzero and close browser resources. The operation verifies visible branding, sign-in heading, username and password inputs and submit button, without interacting with them.

## Single authentication cycle (PERF-01.02)

Use only an explicitly authorized test instance and an isolated synthetic account. The target may be an HTTPS domain or an HTTP(S) IP address with port. No master key or server-side configuration is needed by the driver.

In `tools/perf-browser`, create a private, Git-ignored `.env` file (do not commit or share it):

```dotenv
ENVSHELF_PERF_TARGET=https://test.example.com
ENVSHELF_PERF_USERNAME=synthetic-user
ENVSHELF_PERF_PASSWORD="replace-with-test-password"
# Only for explicitly trusted LAN HTTP (credentials travel in plaintext):
# ENVSHELF_PERF_ALLOW_HTTP=true
```

Run the same command on Windows or Ubuntu:

```sh
node --env-file=.env src/cli.mjs --session
```

Alternatively, inject these variables into the private process environment and use `npm run session`. The existing process environment takes precedence over values in the file. Optional `--target`, `--headed`, `--channel chrome` and `--timeout-ms` retain the probe semantics. No passwords in command arguments. Restrict file permissions and remove the file when no longer needed. Do not enable Playwright debug logs, traces, screenshots, or external browser recording while using credentials. No TLS verification bypass; non-loopback HTTP requires explicit opt-in.

A cycle launches a fresh, nonpersistent context, verifies the login page, fills the username and password, clicks Sign in, checks the HTTP result and signed-in UI identity, reloads and verifies the same authenticated identity, clicks Sign out, then reloads and checks that the session endpoint returns 401 and the sign-in UI returns. Browser-generated requests are intercepted; one same-origin login POST and one logout POST are permitted at their respective steps, without following authentication redirects. No retries after failed login or rate limiting (429). It reports four UTC ACTION records and total elapsed time, using fixed diagnostic codes only. This is not a workload benchmark: interception changes network/cache behavior. On failure, close the browser context and exit nonzero; if login succeeded but logout could not be confirmed, a server-side session may remain until expiry. Do not automatically repeat the failed cycle. No persistent cookies or credentials are saved by the runner.

## Verification

```sh
npm test
npm run test:browser
```

Browser tests use installed Google Chrome and synthetic loopback fixtures. In the repository CI, `npm run test:envshelf` also starts a disposable, previously built EnvShelf executable with generated credentials and temporary data, probes it and runs the authentication cycle over HTTP, then removes only that fixture. The standalone driver never starts or modifies a deployed EnvShelf instance. Subsequent business mutations and workload scenarios require their own implementation and safe scope; see the [approved plan](../../docs/tasks/phase-07-external-browser-workload.md#perf-01-incremental-plan-2026-12-20).

Dependency: pinned `playwright-core` (Apache-2.0), already used for frontend regression. Independently locked so installing the tool does not install Vue or alter the runtime image. Maintain its browser revision and OS compatibility alongside the existing browser test stack.
