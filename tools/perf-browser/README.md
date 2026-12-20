# EnvShelf external browser driver — PERF-01.01

This standalone development tool is not part of the EnvShelf production image. It runs a single real Chromium page navigation and checks that the EnvShelf sign-in page is rendered. It does not log in, fill or submit a form, create data, run load, or query a metrics endpoint.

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

## Verification

```sh
npm test
npm run test:browser
```

Browser tests use installed Google Chrome and synthetic loopback fixtures. In the repository CI, `npm run test:envshelf` also starts a disposable, previously built EnvShelf executable with generated credentials and temporary data, probes it over HTTP, then removes only that fixture. The standalone driver never starts or modifies a deployed EnvShelf instance. All subsequent steps, including authentication and mutating scenarios, require their own implementation and safe scope; see the [approved plan](../../docs/tasks/phase-07-external-browser-workload.md#perf-01-incremental-plan-2026-12-20).

Dependency: pinned `playwright-core` (Apache-2.0), already used for frontend regression. Independently locked so installing the tool does not install Vue or alter the runtime image. Maintain its browser revision and OS compatibility alongside the existing browser test stack.
