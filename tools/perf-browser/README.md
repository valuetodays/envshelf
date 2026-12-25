# EnvShelf external browser driver — PERF-01.01–10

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

## Project / Environment fixture (PERF-01.03)

CI extends the authenticated browser cycle to a bounded, disposable workspace scenario: create two uniquely named projects, switch and rename one, create two empty environments, switch and rename one, delete the two environments individually and delete the two now-empty projects. Two projects are used solely to exercise project switching in this one fixture. All operations are performed via the real UI; browser-generated mutation requests must match a single permitted method, path and exact body. Only run-owned variables and tokens (see below) may be modified; no user settings or existing objects are modified by the driver. It verifies the active UI name and application selection IDs and records successful creation IDs from the corresponding responses, not by searching a name prefix. Deletion requires zero variables and zero remaining environments for a project, enforced again by the application's existing count checks.

A private, exclusively created append-only JSONL journal records a hash of the target origin, run ID, UTC timestamps, synthetic names and object IDs. Intent is synced before allowing the UI mutation; committed records are synced after the successful response. The driver never overwrites a previous journal. Successful execution deletes only tracked empty objects and records COMPLETE. If a request or confirmation is ambiguous, it stops with RECOVERY_REQUIRED (or an incomplete journal on abrupt termination). It does not auto-retry, infer a missing ID or cascade-delete a project with contents. To recover, inspect the journal and audit records on the same disposable instance, reconcile each exact committed object ID and current name/parent/count, and revoke/delete only positively identified run-owned tokens, remove positively identified run-owned variables and then empty run-owned environments/projects through the UI. An unmatched INTENT is not proof of ownership; leave it untouched unless independently established. Do not replay the journal or automatically delete by prefix. CI discards only its own disposable database after completion; it also compares unrelated fixture projects, environments and variables before and after the successful cycle.

This increment deliberately exposes **no deployed-workspace CLI**: the programmatic fixture mode accepts only a loopback origin with an explicit journal path, and runs in the native integration test on Windows/Linux. The public probe/session commands are unchanged. External mutation, unattended recovery, workload execution and non-empty deletion remain disabled/pending further acceptance. Do not point the fixture mode at an existing deployment, including one reachable through a local tunnel. The loopback check is a development guard, not an isolation boundary.

## Variable fixture (PERF-01.04)

Within the single newly created and verified environment, the browser creates two synthetic variables (including an empty value and a Unicode multiline value), searches for keys and no matches, changes metadata and value, verifies reveal/hide behavior, copies the key and edited value, and deletes each variable using the normal confirmation UI. Exact variable IDs, parent IDs, selected UI state and request method/path/body are checked; revealed values are compared in memory without logging them. Copy uses the disposable browser's real clipboard, verifies exact synthetic content and clears it before and after each copy; this fixture must not run on a person's active desktop/clipboard. Only a single tracked variable ID may be deleted at a time; cleanup still requires empty environments and projects.

The journal never contains variable values or remarks, only synthetic keys, IDs, operation types and presence flags. Any ambiguous action stops the run and retains the journal. Existing unrelated fixture variables are checked for unchanged metadata and decrypted value. No repeat workload or deployed mutation CLI is added here.

## Dotenv transfer fixture (PERF-01.05)

Within the newly created empty environment, the fixture previews a fixed two-key synthetic dotenv pasted into the editor and cancels without applying. It uploads the same UTF-8 file from an in-memory buffer, verifies the exact add-only preview counts, key actions, revision and collection ID, and commits with the exact preview token. The post-commit UI-generated variable list must contain exactly the two expected keys with newly validated IDs before the run claims ownership. Import content and preview tokens never enter the journal or report. No Replace All or arbitrary input is permitted.

Download and Copy all operate only on this owned environment after explicit UI confirmation. Verify exact canonical UTF-8/LF bytes both from the response and the actual browser download; verify clipboard content (allow platform CRLF normalization only) and clear it. Delete the downloaded file, individually delete the two reconciled variables, and verify the environment is empty. Browser downloads are enabled only in explicitly authorized workspace runs; closing the browser context also removes its downloads. On ambiguous commit or ownership mismatch stop and retain the journal for reconciliation, never delete by guessed ID or retry. This scenario is a correctness fixture, not a performance measurement.

## Environment comparison fixture (PERF-01.06)

After transfer cleanup, populate two owned environments with four synthetic variables each. Five distinct keys cover equality (including two empty values), unequal values, left-only and right-only keys. Only the exact ordered pair of owned environment IDs may be compared. Assert the complete metadata result, visible headers, difference status and masked cells without storing plaintext. Exercise Diff only, case-insensitive search, no-match and refresh; reveal the empty and unequal synthetic value explicitly, then Hide all. Individually delete all eight validated variable IDs and verify both environments empty before removing them. No comparison of unrelated projects or deployed data.

## Access Token and Activity Log fixture (PERF-01.07)

Through Settings, create one uniquely named disposable token with exactly one owned environment grant, no token IP whitelist and no expiry (immediately revoked and deleted during the same bounded fixture). Verify the one-time receipt and clear it without copying or persisting the credential. Open the exact token, verify response identity/revision/grants and masked export command placeholder, revoke with matching confirmation, verify revision increment and revoked state, then permanently delete with matching confirmation. No token export, editing or global/user policy changes are performed. Token IDs, status and revision are tracked; environment cleanup refuses any remaining owned token. Activity Log is queried via the browser's action filter for create/revoke/delete and checked against the exact token ID and successful outcome. Audit history is not deleted. The fixture independently verifies unrelated token metadata and grants are unchanged and no token plaintext appears in evidence. No release image changes. The deployment pilot below reuses the same operation constraints.

## Deterministic fixture scenario (PERF-01.08)

The programmatic disposable loopback fixture now accepts an optional scenario in the existing `probe(config, options)` call. This is **not** a deployed workload CLI. The normal public probe/session commands remain unchanged. The default fixture still performs the four established stages once in their original order, without pacing.

Example for a disposable test harness which already supplies an exclusive journal path and synthetic session config:

```js
await probe(sessionConfig, {
  session: true,
  workspaceJournal: journalPath,
  scenario: {
    seed: 42,
    paceMs: 5,
    counts: { variables: 2, transfer: 1, comparison: 1, token_activity: 1 },
  },
  emit: event => console.log(JSON.stringify(event)),
})
```

All four count keys are required, including zero for disabled stages. Bounds: unsigned 32-bit integer seed, 0–2 cycles per stage, 1–6 total cycles, integer pacing 0–1000 ms. Unknown fields and invalid bounds fail before browser launch. A fixed 32-bit PRNG and Fisher–Yates shuffle produce the same ordered stage list for identical inputs; object IDs, timestamps and real action timings are not deterministic. Each stage runs its existing complete browser create/use/cleanup cycle before any later stage; preserve exact ownership and mutation permits, and fail closed on ambiguity. Project/environment setup and cleanup remain mandatory. No arbitrary actions or payloads, parallelism, retries, or remote mutations.

The plan is recorded as SCENARIO_PLAN in both emitted events and the journal. STAGE_START and STAGE_COMPLETE events identify the ordered stages; ACTION events include a sequential actionIndex and, where applicable, stage and stageIndex. Pacing is a minimum wait before each subsequent timed action (also applies to setup, login/logout and cleanup); it is excluded from per-action monotonic elapsedMs but included in total run time. Stage cycles are a correctness fixture, not individual arbitrary clicks or a capacity benchmark. The real-service CI uses a known shuffled order with two variable cycles, validates exact action order and counts and proves unrelated data stays unchanged. This stage does not itself schedule concurrent workers or duration-based workloads; statistics and owner-target resource observation remain deferred.

## Bounded concurrent fixture scheduler (PERF-01.09)

The programmatic disposable-loopback harness can now coordinate independent browser sessions:

```js
import { runFixtureWorkload } from './src/workload.mjs'

const controller = new AbortController()
const result = await runFixtureWorkload(sessionConfig, {
  journalDir: newJournalDirectory, // must not already exist
  options: {
    concurrency: 2,
    maxCyclesPerWorker: 1,
    durationMs: 120000,
    warmupMs: 5,
    cooldownMs: 5,
    scenario: {
      seed: 42, paceMs: 5,
      counts: { variables: 0, transfer: 0, comparison: 0, token_activity: 1 },
    },
  },
  signal: controller.signal,
  emit: event => console.log(JSON.stringify(event)),
})
```

This is a fixture-only API, not a deployed workload command. Required integers: concurrency 1–2, maxCyclesPerWorker 1–2, durationMs 1000–120000, warmupMs/cooldownMs 0–5000. The scenario is required and retains PERF-01.08 bounds. For multiple workers, variables and transfer counts **must be zero**: Chrome contexts may share the system clipboard. Use the established single-session test for clipboard operations. Do not run even single-session clipboard fixtures on a person's active desktop. Run only one such harness per disposable test instance/host.

Each cycle is one complete independent browser/context, authentication, unique owned workspace, stage plan, cleanup and sign-out. A worker runs one cycle at a time. No worker retries or shares owned IDs. The active duration is a monotonic **admission deadline**, not a hard process timeout; the cycle limit may finish earlier, and already admitted cycles may drain past the deadline. Pre-run warmup is an idle settling/observation period (no active browser warmup traffic); cooldown is idle after all admitted workers finish. Formal warmup load and deployed-duration boundaries remain for later approval.

Call controller.abort() to stop admission and allow already admitted cycles to complete. A failed or ambiguous cycle stops all new admissions, lets its peers drain, preserves journals and does not infer or automatically replay work. A cancelled or failed workload is not a success. An abrupt process kill or ambiguous action can leave run-owned data and server sessions; follow the existing explicit recovery instructions, never delete by prefix. The existing per-action/browser timeouts still apply.

An exclusive directory contains plan.json (numeric configuration and synthetic scenario, no target/credentials) and one exclusive worker-N-cycle-M.jsonl for each started workspace. WORKLOAD_START/PHASE/END and CYCLE_START/END events record phase, worker/cycle identity, cycle results and peak admitted concurrency; probe events retain their own runId, timing and ownership. No report of sustained capacity is implied. The real-image integration exercises two independent token-only cycles and checks both complete journals and unchanged unrelated records. Cancellation, failure and admission-deadline behavior are tested independently; no live destructive fault injection.

## Workload report (PERF-01.10)

The disposable fixture scheduler writes an exclusive `report.json` (schema version 1) beside `plan.json` and the per-cycle ownership journals after draining all admitted workers. It contains UTC run and phase timestamps, monotonic elapsed milliseconds, scheduler outcome, admitted/failed/passed cycles and peak concurrency, per-operation and combined action counts, success rates (0–1) and latency statistics. Min, max, mean and nearest-rank p50/p95/p99 use successful actions only; zero samples produce null, not zero. Failed action durations remain in the action records. Action timing excludes configured pacing and is browser-observed, not server-side request latency. It is not a resource benchmark.

The report retains at most 1,024 fixed-name action records, with cycle/run identity and stage indices, and never copies arbitrary event properties, URLs, credentials, error bodies or journal object contents. A journal is read only after its cycle has drained (maximum 1 MiB per journal). Cleanup states: COMPLETE (verified terminal zero remaining), RECOVERY_REQUIRED (known remaining counts; ambiguous mutations may exist), MISSING, UNCERTAIN or INVALID. Only COMPLETE is considered clean. Invalid/truncated action evidence or missing cleanup on an otherwise successful cycle fails the report; no automatic retry or cleanup is attempted. Keep incomplete journals for manual reconciliation.

The deployment pilot command below uses the same report format. Resource measurement and owner acceptance remain separate work.

## Deployment pilot (explicit test instance only)

Run this on a separate Windows or Linux driver machine with Node/npm and Google Chrome installed. Use a fresh, dedicated EnvShelf **test** instance, never a shared or production instance. The operator must authorize the exact test target, not just an account: all EnvShelf users have equal privileges. Use HTTPS, or an explicitly opted-in HTTP test network. The command does not change the server binary or install instrumentation.

From `tools/perf-browser`, install with `npm ci`. Copy `pilot.example.json` and edit numeric bounds or stage counts if desired. Copy `.env.example` to a private, Git-ignored `.env.perf` and configure the target, explicit confirmation, username and password. Do not pass credentials as CLI arguments. Then run:

```sh
node --env-file=.env.perf src/deployment-cli.mjs --channel chrome --plan pilot.example.json --journal-dir run-001
```

With all four variables injected into the process environment, use `npm run workload -- --channel chrome --plan pilot.example.json --journal-dir run-001`. The target comes from `ENVSHELF_PERF_TARGET` and explicit confirmation from `ENVSHELF_PERF_CONFIRM_TEST_TARGET`; the confirmation must exactly equal the parsed origin (no trailing slash). The existing `--target` and `--confirm-test-target` flags remain supported; a CLI confirmation conflicting with an environment confirmation is rejected. For non-loopback HTTP, `ENVSHELF_PERF_ALLOW_HTTP=true` is an additional explicit opt-in; TLS verification is never disabled.

The sample runs one full synthetic cycle with all four stages, a 250-ms minimum action interval, five seconds of idle observation before and after, and a 120-second admission window. Existing finite bounds and clipboard restrictions are unchanged. The duration limits new admissions, not the elapsed time of a draining cycle. Run on a dedicated inactive browser host; do not run multiple harnesses against a single test instance or concurrently use its clipboard. Ctrl+C requests admission stop and graceful drain; forced termination or an ambiguous commit can leave run-owned objects/sessions. Retain journals and reconcile explicitly before another run; never delete by prefix or retry automatically.

Use a new private output directory for every run. `plan.json` contains a target-origin SHA-256 fingerprint (not the address), `report.json` contains UTC timing/action statistics/cleanup, and the per-cycle journals contain exact run-owned object evidence. Treat these artifacts as private even though no plaintext secrets are stored. Nonzero exit means the pilot is not a pass; inspect the report and preserve unresolved journals. No direct Prometheus query integration, resource thresholds, formal workload duration or actual owner-target evidence yet.

The hosted test exercises the real deployment CLI against the same disposable fixture and verifies cleanup and unchanged unrelated records. The owner must separately approve the real test target and conduct the actual two-machine observation.

## Ubuntu Docker driver

Run the independent tool on the driver machine, not the EnvShelf host. Ubuntu needs only Git and Docker; the container includes Node, npm, Playwright Chromium and its Linux libraries. It is a one-shot headless command, not a server: no ports, database mount, privileged mode, Docker socket or background restart are needed. No EnvShelf runtime image is built or changed. The exact Node/npm versions and Playwright package/browser revision are pinned; the base image version tag and Debian packages are not digest/snapshot-pinned. Only supported Chromium is installed, not Google Chrome, Firefox or WebKit. Do not supply `--channel chrome` or `--headed` in the container.

From a clean existing checkout, as a non-root user with Docker access:

```sh
cd tools/perf-browser
docker build -t envshelf-perf:local .
mkdir -p ../../local-reports/perf-browser && chmod 700 ../../local-reports/perf-browser
```

Copy `.env.example` to a private `.env.perf` in this directory (`chmod 600 .env.perf`), using Docker env-file syntax with literal, unquoted values. The file is ignored by Git and excluded from the Docker build context. Use credentials of the dedicated test instance, not the EnvShelf master key.

```dotenv
ENVSHELF_PERF_TARGET=https://test.example.com
ENVSHELF_PERF_CONFIRM_TEST_TARGET=https://test.example.com
ENVSHELF_PERF_USERNAME=your_test_username
ENVSHELF_PERF_PASSWORD=your_test_password
```

Replace the example domain with the explicitly authorized dedicated test instance (not production). The target and confirmation must match exactly; no credentials in command arguments. Use a fresh run directory each time.

```sh
docker run --rm -it --init --user "$(id -u):$(id -g)" \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  --tmpfs /tmp:rw,nosuid,nodev,size=512m --shm-size=256m \
  --env-file .env.perf \
  --mount "type=bind,src=$PWD/pilot.example.json,dst=/config/pilot.json,readonly" \
  --mount "type=bind,src=$(realpath ../../local-reports/perf-browser),dst=/reports" \
  envshelf-perf:local \
  --plan /config/pilot.json --journal-dir /reports/run-001
```

### Docker Compose (recommended on Ubuntu)

The checked-in `docker-compose.yml` provides the same restricted one-shot driver. Docker Compose 2.30 or newer is required for `env_file.format: raw`, so literal passwords (including dollar signs and quotes) are not interpolated. Use Docker env-file syntax and do not surround values with extra quotes unless the quotes are part of the password. See [Compose env_file reference](https://docs.docker.com/reference/compose-file/services/#env_file).

Use the same private `.env.perf` and `pilot.example.json` described above; no command-line target or credentials are needed. From `tools/perf-browser` as a non-root user with Docker access:

```sh
mkdir -p ../../local-reports/perf-browser && chmod 700 ../../local-reports/perf-browser
docker compose build
PERF_UID=$(id -u) PERF_GID=$(id -g) PERF_RUN_ID=run-$(date -u +%Y%m%dT%H%M%SZ) docker compose run --rm envshelf-perf
```

The build is needed only when the tool image is absent or its source changes. Repeat only the run command for a new report directory. The Compose service does not restart after success or failure and exposes no ports. Do not reuse an existing run ID. Keep `.env.perf` private and the host report path writable by the non-root UID/GID. The direct Docker command remains supported.

The normal Docker bridge network accesses the configured DNS name/IP; no published port or shared Docker network with EnvShelf is needed. Do not use localhost for a service on another machine. Do not disable TLS verification; non-loopback plaintext HTTP requires the existing explicit opt-in and cannot reliably exercise browser clipboard APIs on insecure origins. Use HTTPS for the complete example. The driver runs as the invoking non-root UID/GID so host evidence stays accessible to that user; do not use UID 0. Browser sandbox behavior is unchanged from the Playwright driver (Chromium sandbox disabled by default); the container uses non-root and reduced privileges, not a security boundary for untrusted sites. Use only trusted, dedicated test targets.

After completion, read `../../local-reports/perf-browser/run-001/report.json` and retain the matching plan/journals. Ctrl+C requests graceful drain; abrupt container termination can leave records or sessions, so preserve journals and reconcile before another run. The container is removed by `--rm` but the bind-mounted reports remain. Delete the local driver image if no longer needed using `docker image rm envshelf-perf:local`. The real target needs separate owner authorization.

## Sustained workloads (PERF-02.01/02.02)

The original pilot remains the default. Use the separate checked-in
`duration.example.json` to opt in to duration-based admission. Keep all
four private target/credential settings unchanged. Run only on an explicitly
authorized dedicated test instance, not a shared or production instance.

From `tools/perf-browser`, build the updated driver once and select the
duration plan through the same Compose service:

```sh
docker compose build
PERF_PLAN_FILE=duration.example.json PERF_UID=$(id -u) PERF_GID=$(id -g) PERF_RUN_ID=run-$(date -u +%Y%m%dT%H%M%SZ) docker compose run --rm envshelf-perf
```

The example has five minutes of active admission, one minute of idle
baseline and five minutes of idle recovery observation. Use a new unique
run directory. For 15, 30 or 60 minutes copy the example to a private plan
and change `durationMs` to 900000, 1800000 or 3600000 respectively; select it
using `PERF_PLAN_FILE` (a filename relative to this tool directory).
The direct CLI can instead use `--plan duration.example.json`.
The existing millisecond-based configuration is preserved.

| Field | Duration-mode bounds / meaning |
| --- | --- |
| execution | Exactly duration (omit for the original pilot) |
| concurrency | 1–10 independent browser workers; start with 1 or 2 |
| durationMs | 1000–3600000, monotonic admission window |
| warmupMs / cooldownMs | 0–300000 each, idle |
| maxCyclesPerWorker | 1–240; concurrency × maxCyclesPerWorker must be at most 240 |
| scenario.paceMs | 250–1000 minimum delay between timed actions |

Other scenario rules, origin confirmation, and mutation permits are unchanged.
Each admitted cycle starts a fresh browser/session and owns unique synthetic
data; stage order stays deterministic. Start subsequent cycles no sooner than
15 seconds after the previous cycle of that worker began, and only after browser close,
successful operations and verification of the exact journal's COMPLETE state.
No retries, rate-limit bypass or concurrent clipboard use. The admission
deadline stops new cycles, not an in-flight mutation. Allow the final cycle
to drain, then observe recovery. Ctrl+C stops admission and drains; an abrupt
container kill can leave objects that require manual reconciliation.

A duration-mode PASS requires reaching the admission deadline
(`DURATION_LIMIT`) with at least one successful cycle, no failures and
complete evidence. Any worker exhausting its cap before the deadline stops new admissions globally. An earlier cap (`CYCLE_LIMIT`), failure or cancellation
is not a completed duration test, even if all admitted cycles cleaned up.
The report retains schema version 1 and all action records, with a bounded
256 actions per cycle and 61,440 total at the maximum plan size. The
legacy pilot retains its 1,024 total action limit. Each journal is still
validated with the existing 1 MiB read limit; reserve adequate private disk
space for up to 240 journals and the expanded JSON report. Evidence overflow
or invalid cleanup stops progression and prevents a PASS; preserve journals
on failure. No secrets, arbitrary payloads or metric labels are added.

The five-minute example is about eleven minutes plus final-cycle drain and
report generation. Watch Grafana around the explicit UTC warmup, active
and cooldown timestamps and preserve the report. Unit tests simulate all
duration bounds including a one-hour schedule; hosted integration uses
short disposable scenarios, not an actual hour-long service benchmark.
The owner must separately run/accept real sustained tests. No automatic
Prometheus collection or server changes in these increments.

### Concurrent sustained example (PERF-02.02)

`concurrent.example.json` uses two workers, the same five-minute admission
window and idle observation periods, and comparison/token stages only. Each
worker launches its own browser, context, session and exact-ID journal per
cycle. Clipboard-dependent variables and transfer stages are rejected for
any plan with multiple workers, including the short pilot. The single-worker
example is unchanged. All workers share the configured test account; do not
assume this account provides data isolation. No rate-limit bypass or retries.

```sh
PERF_PLAN_FILE=concurrent.example.json PERF_UID=$(id -u) PERF_GID=$(id -g) PERF_RUN_ID=run-$(date -u +%Y%m%dT%H%M%SZ) docker compose run --rm envshelf-perf
```

For later separately approved runs, clone the example and set concurrency
to 5 or 10 and maxCyclesPerWorker to at most 48 or 24 respectively. The
aggregate cycle budget remains 240. A long test may hit that budget early
and correctly return FAIL rather than claim sustained success. Increase
concurrency gradually, watch driver-host CPU/memory separately, and compare
with a one-worker run using the same clipboard-free scenario. Ten workers
is a configuration ceiling, not proven capacity. The hosted real-browser
Compose check uses two workers; ten-worker scheduling is unit-tested.
No production or shared target, parallel harnesses or automatic recovery.

## Automatic Prometheus evidence (PERF-02.03)

Keep the existing private EnvShelf settings in `.env.perf`. Append the
following (example addresses only; use the existing Prometheus query API,
not EnvShelf's /metrics endpoint; Grafana's datasource proxy is also supported):

```ini
ENVSHELF_PERF_PROMETHEUS_URL=http://prometheus.example.internal:9090
ENVSHELF_PERF_PROMETHEUS_JOB=envshelf
ENVSHELF_PERF_PROMETHEUS_INSTANCE=envshelf.example.internal:8080
ENVSHELF_PERF_PROMETHEUS_STEP_SECONDS=30
ENVSHELF_PERF_PROMETHEUS_MAX_AGE_SECONDS=90
```

The instance must exactly match the Prometheus `instance` label, not the
browser target. Use an endpoint reachable from inside the driver container;
localhost there refers to the driver itself. URL supports an optional reverse
proxy path prefix; do not include /api/v1/query_range, a query, fragment or
embedded credentials. Omit all monitoring variables to disable collection
(the default). JOB defaults to envshelf, STEP_SECONDS to 30 (15–120),
MAX_AGE_SECONDS to max(90, 2 × step), configurable from step to 300. Choose
the step and freshness threshold according to the actual scrape interval.

For authenticated Prometheus, optionally set either
`ENVSHELF_PERF_PROMETHEUS_BEARER_TOKEN` or both
`ENVSHELF_PERF_PROMETHEUS_USERNAME` and `ENVSHELF_PERF_PROMETHEUS_PASSWORD`
in the same private file. Omit unused auth variables (do not set empty
placeholders). Use HTTPS for credentials; HTTP authentication requires
explicit `ENVSHELF_PERF_PROMETHEUS_ALLOW_HTTP=true` on a trusted test
network. Protect monitoring access; never commit .env.perf.

### Grafana HTTPS-only access

If Prometheus is private and Grafana HTTPS is reachable, use a Grafana service
account with Viewer access and permission to query the Prometheus datasource.
Create a service account token, then locate the datasource UID in Grafana's
datasource settings/URL (not its display name). In the private env file:

```ini
ENVSHELF_PERF_PROMETHEUS_URL=https://grafana.example.test/api/datasources/proxy/uid/PROMETHEUS_UID
ENVSHELF_PERF_PROMETHEUS_BEARER_TOKEN=REPLACE_WITH_PRIVATE_SERVICE_ACCOUNT_TOKEN
ENVSHELF_PERF_PROMETHEUS_JOB=envshelf
ENVSHELF_PERF_PROMETHEUS_INSTANCE=envshelf.example.internal:8080
```

Replace placeholders; the job/instance are the exact labels in Grafana Explore
(e.g. query `up{job="envshelf"}`). The driver appends /api/v1/query_range.
Keep token private; do not open the Prometheus port just for this tool. This
path was successfully exercised by the owner.

Run the same Compose command with duration.example.json or
concurrent.example.json. No new service, dependency or EnvShelf settings.
After the browser workload has drained and the original report is written,
the driver sends a fixed set of read-only GET range queries to Prometheus,
one at a time (10-second client timeout, 512 KiB response limit, at most
two-hour UTC observation window, no redirects or retry). It samples scrape
health, uptime, CPU percent of one logical core, RSS, heap, goroutines, DB/WAL,
in-flight HTTP handlers, cumulative GC count and pause seconds. Only exact
job/instance labels are selected; unexpected/multiple series are rejected.
Scrape freshness is checked using timestamp() and the configured threshold;
non-UP samples mask other metrics. This identifies stale data beyond the
threshold, not every missed scrape. CPU rate uses max(120, 2 × maxAge)
seconds and can include work before the phase boundary. Gauges are evaluated
on the query grid, not raw scrape timestamps. No causal attribution.

The new private `metrics.json` is written in the same unique run directory
with the same workload ID and phase timestamps. Each metric has aligned UTC
samples, null gaps, per-phase sample/missing counts, min/max/mean/last and a
fixed diagnostic code. No endpoint, instance label, credentials, raw server
messages or Prometheus response bodies are persisted. The original
report.json and its PASS/FAIL meaning are unchanged. COMPLETE means all
configured metrics have values at every evaluation point and each phase
has samples; PARTIAL/FAILED indicate missing or invalid evidence (including
older images missing uptime, very short phase windows or a cancelled run).
No null is converted to zero. A failed browser workload exits 1; a successful
workload with incomplete enabled monitoring exits 2; both successful exit 0.
A monitoring error never reruns or modifies browser operations. Cancelled
workload skips queries. Prefer duration plans with sufficient idle windows;
the short pilot may not yield a sample in each phase. Retain both reports,
the plan and journals. No live Prometheus deployment was accessed during
development; validate against your own dedicated test setup after CI.

## Timing separation (PERF-02.04)

Login and session reload include waiting for the Projects sidebar to show a
project or the empty state within the configured wait timeout. A workspace
load alert stops the run with `PROJECTS_LOAD_FAILED`. This prevents the
scripted reload from interrupting a pending project list. No extra fetch,
sleep or retry is added. Compare these action times with the same driver version.

For Playwright request failures, `network.records[].failureKind` and the
overall and per-operation `failureKinds` counters distinguish `aborted`,
`timeout`, `dns`, `connection`, `tls` and `other`. An abort signal alone
does not establish who cancelled the request. Unknown or missing reasons
fall back to `other`. All still count as `failed`. Completed HTTP errors
remain in their 4xx or 5xx class. Older reports lack these fields.

Existing `report.json` actionRecords/byAction are end-to-end browser action
durations, including UI waits/assertions. The additional `network` section
has per-request UTC observations, outcome class, method, fixed API operation
group and elapsed milliseconds (monotonic driver clock between Playwright
request and requestfinished/requestfailed events). It reports 2xx-only latency
percentiles, counts of all outcomes, per-group/method summaries and raw
**redacted timing** records. Requests on the same origin under /api/v1/ only;
no URLs, IDs, query strings, headers, bodies or raw errors are persisted.
The 512 request budget per cycle includes unfinished requests (maximum
122,880 retained records for 240 cycles). Dropped, unfinished and invalid
evidence are counted; missing evidence is UNAVAILABLE, truncated evidence is
PARTIAL. Browser functional PASS/FAIL is unchanged; timing evidence is
independent. A network failure is different from HTTP 4xx/5xx; unknown
response status is reported separately.

The observation includes browser/driver routing, including the existing
route.fetch/fulfill bridge for protected requests, the network, response
transfer and scheduling; not pure wire latency. Compare records against
action intervals and cycle IDs, not by assigning background/overlapping
requests to an arbitrary action. No request policy or payloads are changed.

Optional `metrics.json.serverTiming` contains three new read-only historical
queries: HTTP handler requests/second, mean duration in seconds, and
histogram-estimated P95 seconds. They use the existing
envshelf_http_request_duration_seconds_count/sum/bucket series, exact instance
and job, freshness and UP checks; the rate window is max(120, 2 × maxAge)
seconds. Rate windows may overlap phases. These are service-wide observations,
including unrelated traffic (excluding /metrics), not API/action-specific
measurements. Zero request rate implies undefined mean/P95 (null with
NO_TRAFFIC); gaps are null, not zero. Timing evidence has its own status and
does not change the existing 11-resource-metric status/exit semantics.
A phase's mean of sampled rates/quantiles is not a whole-phase weighted
mean or quantile. Histogram accuracy depends on the exported buckets.

Do not subtract these three different populations to estimate network-only
or UI-only latency. Use them to identify a candidate layer for subsequent
targeted measurement. No service instrumentation or image upgrade is needed.

### New Ubuntu host build troubleshooting

If the default driver image cannot build, test access to the Debian package
and Playwright browser download endpoints from that machine/container. A
reachable distribution mirror may help; slim bases can lack CA certificates
so provide trusted CA roots before using HTTPS package repositories (do not
disable TLS or APT signature verification). If Chromium's large download is
blocked, an optional local-only alternative is an official version-matched
Playwright image containing the browser and libraries, with the pinned
Node 24.24.0 runtime from node:24.24.0-bookworm-slim. Keep the Playwright
package and browser image revision matched (1.66.0 here), use the pinned npm
version and npm ci, and preserve the non-root user and existing Compose
restrictions. Do not commit local mirror overrides or change the default
Dockerfile for a machine-specific network issue.

Before first Compose run, from tools/perf-browser, ensure the host report
directory exists and is owned by the invoking user. If Docker previously
created this dedicated directory as root:

```sh
mkdir -p ../../local-reports/perf-browser
sudo chown "$(id -u):$(id -g)" ../../local-reports/perf-browser
ls -ldn ../../local-reports/perf-browser
```

Do not recursively change ownership of unrelated directories or run the
driver as root. Use a fresh run ID.

## Verification

```sh
npm test
npm run test:browser
```

Browser tests use installed Google Chrome and synthetic loopback fixtures. In full/current-build repository CI, `npm run test:envshelf` starts a disposable, previously built EnvShelf executable with generated credentials and temporary data, probes it, runs authentication and the isolated workspace cycle over HTTP, then removes only that fixture. Driver-only CI instead pulls the exact published Trial image selected by the workflow, runs the same cumulative integration scenario on Ubuntu in a disposable loopback-only container with fresh synthetic data, and removes its exact container ID. No application compilation or EnvShelf image build is required. The Linux published-fixture test additionally builds only the standalone driver image and exercises the full mounted example with headless Chromium; it removes its exact test container and unique local driver tag. It also runs the checked-in Compose entry point against the isolated fixture with a unique project and verifies report/cleanup; that project is removed independently. Unit and synthetic browser tests still run on Ubuntu and Windows. See [CI strategy](../../docs/design/ci-strategy.md). The fixture API never targets a deployed instance. The separately confirmed deployment pilot can mutate only run-owned synthetic data; actual execution on a designated test instance requires owner approval. Subsequent workload scenarios require their own implementation and safe scope; see the [approved plan](../../docs/tasks/phase-07-external-browser-workload.md#perf-01-incremental-plan-2026-12-20).

Dependency: pinned `playwright-core` (Apache-2.0), already used for frontend regression. Independently locked so installing the tool does not install Vue or alter the runtime image. Maintain its browser revision and OS compatibility alongside the existing browser test stack.

### Target runtime identification

Before each authorized deployment workload, after validating the target, plan and exclusive report directory, the driver sends one read-only GET to `/info` on the configured target origin. It does not sign in, send credentials, follow redirects, change TLS verification or request another host. The request runs before WORKLOAD_START and warmup, with a timeout of at most five seconds and a 4 KiB response limit. It is not part of the browser workload or action timings.

An exclusive private `info.json` in the run directory contains the workload ID, schema version, UTC capture time, status, reason and validated runtime metadata. The same snapshot appears as `targetInfo` in `report.json`. Keep the snapshot with the plan, report and metrics evidence, even if the workload is interrupted. The driver saves only the documented fields: version, gitCommit, startedAt, uptimeSeconds, goVersion, os and arch. It never stores arbitrary response fields, URLs, raw bodies, headers or errors.

`COMPLETE` indicates a validated version and commit; `PARTIAL` indicates the service reports an unknown commit; `UNAVAILABLE` identifies an older deployment, access denial, redirect, timeout, non-JSON/invalid data or request failure via fixed reason codes; `SKIPPED` indicates cancellation. These statuses do not change workload PASS/FAIL or Prometheus evidence status. A missing snapshot cannot establish the target version. A snapshot identifies the process before warmup only; it does not prove the process or image remained unchanged throughout the run.

No new environment variables or package dependencies are required. The existing target URL is reused; if the reverse proxy blocks /info, permit access only from the trusted monitoring/driver network if needed, rather than exposing it publicly. The disposable fixture scheduler does not perform this deployment preflight. Simple probe/session modes remain unchanged and do not create workload reports.

### Linux host execution timing

Use the host wrapper to reuse the existing local driver image, mount the current source read-only, and capture the complete Docker Compose command duration, including container startup/exit and optional monitoring collection. From an existing checkout:

```bash
cd tools/perf-browser
PERF_PLAN_FILE=concurrent.example.json bash run-docker.sh
```

The wrapper defaults to the concurrent plan and current UID/GID, generating a unique UTC run ID (including the host shell PID) unless PERF_RUN_ID is explicitly supplied. It requires the already-built envshelf-perf:local image and does not run a build. It uses the existing .env.perf settings. An existing run ID is rejected, not overwritten. It prints start/end UTC instants, elapsed seconds, original Docker exit code, and the execution record path, followed by the absolute report directory as the final line. If no run directory was created, it explicitly reports this and prints the parent report directory instead. After a returned command (success or failure), the private execution.json in the run directory records schemaVersion, runId, startedAt, endedAt, elapsedSeconds (Bash elapsed time in seconds, millisecond precision; null if unavailable) and exitCode. If the container fails before creating its run directory, a sibling <runId>.execution.json records the failure. Abrupt termination of the host wrapper may prevent the final record. This is host command time, separate from workload phases and browser timings in report.json. Archive all files in the run directory together; no service changes or image rebuild are needed for this wrapper.


## Sequential concurrency matrix (PERF-03.01)

On a dedicated test instance, with the existing private `.env.perf` target,
credentials, explicit target confirmation and Grafana/Prometheus settings,
run from the existing checkout on the Linux driver host:

```sh
bash run-matrix.sh
```

This runs 1, 2, 5, then 10 independent browser workers sequentially using
the same 51-action comparison/token scenario as `concurrent.example.json`,
250 ms pacing, 60 s warmup, 300 s admission and 300 s recovery plus drain.
The per-worker limits are 240, 120, 48 and 24 respectively (240 aggregate
per stage). A safety limit, failed cycle, incomplete enabled monitoring,
or other nonzero runner result stops the matrix immediately; no retry.
Allow roughly 45–50 minutes if all stages complete. Monitor the driver host
as well as EnvShelf; ten workers may exhaust driver CPU/memory/shared memory
or encounter service rate limits. Do not relax protections to force success.

No build, host Node or new credentials needed. The wrapper overrides
`PERF_PLAN_FILE` and `PERF_RUN_ID` for each stage. Optionally choose a fresh
`PERF_MATRIX_ID` (safe ASCII identifier, at most 76 characters). It prints
the batch path; private `matrix.jsonl` records start/end UTC instants, stage
IDs, plan names, worker counts and actual exit codes. Each stage has its
own sibling run directory `<matrixId>-w1`, `-w2`, `-w5`, `-w10`,
including existing plan, runtime info, workload and monitoring evidence
when configured, and host execution records. Preserve the batch directory,
all stage directories and any sibling failure execution records together.
Existing IDs are rejected. A local matrix lock prevents concurrent matrix
wrappers; do not run other harnesses simultaneously. If abruptly stopped,
inspect container/cleanup state and the manifest before manually removing
a stale lock. No automatic resume, deletion or recovery. A COMPLETE
manifest means the four runner commands returned zero, not a capacity or
resource acceptance result; optional monitoring/info may be unavailable.
Confirm consistent service identity and plan/metric coverage before comparing
stages. See the offline cross-stage summary below.

### Failure diagnostics and persistent sessions (PERF-03.01 F01/F02)

New reports retain numeric HTTP `statusCode` when a response is observed,
and finite allowlisted action `code` and cycle `probeCode` (unrecognized
codes become UNKNOWN). No raw request/response body, URL, credentials or
arbitrary exception text. A transport failure is still a transport failure
even if a response status was observed.

The default matrix remains a full login/work/logout lifecycle per cycle.
For a dedicated test target, use the opt-in persistent-session matrix:

```sh
PERF_MATRIX_SESSION_MODE=persistent bash run-matrix.sh
```

The four `matrix-session-*.example.json` plans add
`"sessionMode": "persistent"` to the matching duration plans. Each worker
logs in once, keeps its own browser context, reloads and verifies identity
for each subsequent business cycle, and performs UI logout and signed-out
reload after its last successful cycle. No new login on expiry or failure,
no cookie export, retries, or change to EnvShelf authentication policy.
Each business cycle still owns exclusive synthetic data, a distinct journal
and exact mutation permissions. A failed or ambiguous cycle stops admission;
its browser context closes without further mutations, so its server session
may remain until normal expiry. Healthy peers drain and finalize.

`report.json.sessionFinalizations` records the separate per-worker final
logout actions, network evidence, UTC timing and outcome. Finalization
failure fails the workload even if all business cycles passed. Cycle-level
action/request counts exclude finalization and idle time between cycles;
monitoring still includes the actual active phase through finalization.
The first cycle includes login, subsequent cycles do not. Compare business
cycle throughput and resource evidence rather than raw request totals
between session modes. The matrix manifest identifies the selected mode.
No service image or local browser image rebuild is required for current
source mounts. Verify on the dedicated test target only after hosted CI.

### Offline cross-stage summary (PERF-03.02)

The matrix wrapper attempts to generate `summary.json` and `summary.md` in
the batch directory after a COMPLETE or STOPPED manifest, without changing
the original workload exit status. A summary failure prints a warning;
raw evidence is retained. The summary runs in the existing local image
without a network, Compose environment file, browser, or image rebuild.

For a previously completed or stopped matrix, run from tools/perf-browser:

```sh
bash summarize-matrix.sh MATRIX_ID
```

Replace MATRIX_ID with the printed batch identifier. Keep the manifest
and sibling stage directories together under local-reports/perf-browser.
This is an offline operation; no new workload is executed. For an archive
on another machine with Node installed, use
`node src/matrix-summary.mjs REPORTS_ROOT MATRIX_ID REPORTS_ROOT/MATRIX_ID`.
Do not run this against an actively writing matrix. The wrapper never
overwrites existing summaries; retain previous files elsewhere before
explicitly regenerating. An interrupted summary may leave one output.

The reports distinguish the runner exit result from verified evidence,
NOT_RUN from incomplete/failed, absent status codes from numeric HTTP
codes and unavailable monitoring from zero. Counts include separate
cycle and session-finalization populations; per-stage metrics include
coverage and units. Throughput is passed cycles divided by actual
active-plus-drain/finalization minutes; speedup and efficiency are emitted
only for complete stages with matching recorded target/process identity,
plan settings and monitoring windows. JSON includes per-phase resources
and per-action successful-request timing; Markdown provides human-readable
tables. Percentiles are not pooled across stages; a matched report is
not maximum-capacity certification or an assurance of identical host load.

### Sustained observation (PERF-03.03)

Use a dedicated test target. Run from the existing Linux checkout with the
same private .env.perf and already built envshelf-perf:local image. Monitoring
configuration is **required** for this profile; the existing target
confirmation and ownership guards remain in force. Use one harness at a time.
Start with 30 minutes and review its result before increasing duration:

```sh
PERF_PLAN_FILE=stability-30.example.json PERF_RUN_ID=stability-30-$(date -u +%Y%m%dT%H%M%SZ) bash run-docker.sh
```

| Plan | Active admission | Maximum cycles per worker / total | Minimum wall time |
|---|---:|---:|---:|
| stability-30.example.json | 30 min | 60 / 300 | 36 min |
| stability-60.example.json | 60 min | 120 / 600 | 66 min |
| stability-120.example.json | 120 min | 240 / 1200 | 126 min |

All three use profile=stability and fixed 5 persistent workers, same
comparison/token scenario, 250 ms pacing, minimum 30 s cycle-start
interval per worker, 60 s warmup and 300 s cooldown plus final drain and
monitoring queries. Workers maintain individual sessions; no repeated login
or retry. The profile does not change the earlier matrix, which admits
cycles at a minimum interval of 15 s. Therefore the sustained profile is
not a matched throughput comparison with that matrix. No image rebuild.

Use the printed run directory; preserve execution.json, info.json,
plan.json, report.json, metrics.json, stability.json and all journals.
stability.json includes five-minute buckets of admitted cycles, successful
action/HTTP latency stats and sampled resource/handler metrics, with missing
values distinguished from zero. Cycle outcomes are assigned by admission
time, the last bucket includes drain and finalization time in its denominator;
cycle action/HTTP counts exclude separate finalization. Resource values
preserve original metric units (CPU percent of one core, bytes, seconds,
or counts). The checks field records evidence completeness, duration,
cleanup, session finalization and sampled uptime continuity. COMPLETE is
not proof of absence of resource leaks or production capacity. Review early
versus late buckets and monitor driver-machine resource use separately.
The maximum 120-minute run is bounded to 1200 cycles, each with up to 64
actions and 192 HTTP records, plus separate finalization. A missing journal,
truncated/rejected network evidence, cap exhaustion before deadline or
failed cycle stops admission; peers drain. The historical monitoring
window is capped at 150 min for this profile, and queries occur after the
workload. Monitor Grafana during testing; these queries do not abort on a
live resource threshold. Incomplete evidence or observed process restart
prevents a stability COMPLETE result. Exit codes retain prior semantics
(1 workload failure; 2 workload passed but required evidence incomplete).
Never run multiple plans concurrently or automatically retry a failed run.


## Usage-frequency plan preview (PERF-03.08.01A)

Offline only; no target, secrets, browser, network, deployment or measurement. From this directory:

```sh
npm run usage-plan -- usage-serial.example.json
npm run usage-plan -- usage-parallel.example.json
```

The JSON describes deterministic 100-task blocks, logical pre-seeded fixture shape/hash, and planned phases prepare/warmup/measure/cooldown/cleanup. Only measure is marked measured; this is not actual phase evidence. Parallel replaces clipboard tasks with reveal/hide or download in the same action families. Closed bounded schema supports 1/5 workers, 1–3 blocks each, 10/100 variables per environment or serial-only 500; separate 1000-variable limit tests remain planned. No real IDs or plaintext fixture values in output. Do not pass these files to the existing workload CLI. Browser fixture, exact-ID ownership, measured adapters and reports are subsequent increments; existing stability plans are unchanged. See [usage plan](../../docs/testing/phase-07-perf-03-08-usage-frequency-plan.md).


### Bounded usage fixture (PERF-03.08.01B)

A test-only programmatic `probeUsageFixture` entry accepts a parsed loopback session config and exclusive journal file. It creates 2 projects, 4 environments and 40 synthetic variables in one disposable session, revisits all and verifies actual values, then deletes tracked individual variables and empty environments/projects. Setup/revisit/cleanup observations are not measurements. Existing request permits and recovery journals are retained; no public CLI, remote mode, 100/500 or multi-worker execution in this increment. The existing hosted real EnvShelf test exercises this path and verifies unrelated data is unchanged. Use only disposable test fixtures; never run on an operator's live service. See the [usage plan](../../docs/testing/phase-07-perf-03-08-usage-frequency-plan.md#5-bounded-browser-fixture-candidate-2026-12-24).

### U01 offline manifest (U01.01A)

```sh
npm run usage-manifest -- usage-u01.example.json
```

The example contains synthetic expected identities; it is not an authorized target. This command only validates and emits an offline canonical manifest for U01-A/B/C/D, with complete task blocks, exact fixture/temporary claim counts, bounded pacing and 600–900s measurement intent, plan/manifest SHA-256, and required preflight/calibration. It does not load credentials, verify target identity, launch a browser, access the network or execute a workload. A valid manifest remains NOT_GRANTED / REQUIRED_NOT_RUN. See the [formal U01.01A contract](../../docs/testing/phase-07-perf-03-08-usage-frequency-plan.md#u0101a--offline-execution-manifest-candidate-2026-12-25) for input constraints and identity formats. Real isolated-target authorization and actual preflight remain later increments.
