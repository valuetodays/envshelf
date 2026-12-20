# SEC-003 — Low-memory trial password hashing (2026-12-20)

Owner authorized a narrow password-hashing change for the internal-tool trial: bcrypt cost 12, at least 12 Unicode code points and at most 72 UTF-8 bytes, no Argon2id historical-account compatibility or migration, no new config or dependency. Keep the existing value encryption, master key, token/session hashes, rate limits and all other security and data contracts. Use a separate fresh data directory for testing; never delete existing data. Full CI and owner RSS observation required; no tag or acceptance closure.

The owner observed 79.21 MiB login RSS returning to 14.58 MiB; the former KDF allocates 64 MiB. bcrypt uses about 4 KiB of algorithm state, not an RSS guarantee. Use the already pinned golang.org/x/crypto module; OWASP prefers Argon2id for new applications, so this is a deliberate security/resource tradeoff, not equivalent security.

- Generate bcrypt cost 12 with random salts; accept only the canonical generated profile, fail closed on malformed or unexpected costs. Unknown accounts retain dummy work. Handle generation errors transactionally.
- Retain minimum 12 Unicode code points, required ASCII uppercase/lowercase/digit, invalid encoding/control/blank rejection, exact spaces and spelling, with a new 72-byte maximum on all password paths. Reject rather than truncate.
- Mirror policy in UI, API, CLI and documentation. Retain existing rate limits, session revocation, audit and protected-account behavior.
- No schema change, no value encryption or token/session digest changes. No legacy Argon2id login or migration; existing Argon2id protected account fails startup, old snapshots are incompatible. Preserve old volumes and key separately.
- Verify canonical profile, salt randomness, wrong/malformed/oversize passwords, startup and account operations, CLI recovery, UI validation, Docker smoke and existing cumulative full CI. Historical schema migration fixtures remain unchanged to test preservation of historical data, not login compatibility.
- Observe RSS in an independently initialized deployment; no measured improvement or formal performance acceptance is implied by this change.


## Engineering decision record

### Context and priority

EnvShelf is primarily a lightweight internal tool for a small number of trusted users, commonly deployed alongside other services on resource-constrained hosts. Authentication is relatively infrequent, but the service should remain lightweight even when an operator signs in. Trial-04 observations reproduced a transient RSS increase from about 15 MiB to about 79 MiB during login; the allocated Go heap was consistent with the configured 64 MiB Argon2id working memory. These observations are not a controlled benchmark or evidence of a memory leak.

The owner explicitly prioritizes reducing authentication memory overhead and does not require compatibility with existing trial account databases. The decision is to change the password KDF only, not the protection of stored environment variables.

### Alternatives considered

| Option | Algorithm working memory per verification | Engineering tradeoff |
| --- | ---: | --- |
| Keep Argon2id (64 MiB, t=3, p=4) | 64 MiB | Retains the existing memory-hard profile and compatibility, but leaves the observed transient allocation unchanged. |
| Tune Argon2id (19 MiB/t=2/p=1 or 7 MiB/t=5/p=1) | 19 MiB or 7 MiB | Retains memory-hard password hashing and reduces the allocation; still intentionally uses MiB of memory. Lower memory profiles require a CPU/security tradeoff, not an assertion of identical defense to the original profile. |
| bcrypt, cost 12 (selected) | About 4 KiB of core algorithm state | Removes the deliberate multi-MiB memory allocation; CPU cost remains adjustable, but bcrypt has weaker resistance to offline parallel hardware guessing and a 72-byte password limit. No claim of equivalent security or measured service RSS. |

See [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [RFC 9106](https://www.rfc-editor.org/rfc/rfc9106.html), and [Go bcrypt package](https://pkg.go.dev/golang.org/x/crypto/bcrypt). OWASP prefers Argon2id for new systems and recommends a work factor of at least 10 for legacy bcrypt use; the selected fixed cost 12 is an explicit project decision, not a general recommendation for new secret-management applications.

### Accepted costs and retained safeguards

- Lower memory consumption is gained by giving up Argon2id's memory hardness, which raises the risk of offline guessing if a database containing password hashes is stolen. Internal deployment alone does not eliminate this risk.
- Keep strong, unique passwords, random salts, fixed bounded work factor, existing online rate limiting, generic failure behavior, session revocation, audit and access restrictions. Online rate limits do not protect against offline guessing. Restrict application and database/backup access; use HTTPS for networked deployments and keep the master key separately protected.
- Accept the narrower password size contract (minimum 12 Unicode code points, maximum 72 UTF-8 bytes); never silently truncate. No compatibility mechanism for prior trial password hashes is implemented. Preserve the prior image/data/key and use a fresh, separately initialized database. Do not delete data as part of an upgrade.
- No new configuration option, runtime dependency, schema change, or changes to AES-256-GCM value encryption, master-key semantics, Access Token or session digest algorithms. Account password hashing is irreversible; environment variable values remain reversibly encrypted for authorized retrieval.

### Validation and reconsideration

Verify account, CLI, API, UI, backup/restore and cumulative security regressions through the existing full CI. Follow with owner observation of successful/failed logins in an isolated deployment while tracking RSS, Go heap, CPU and latency. Algorithm working memory is not process RSS; do not promise a particular RSS or authentication latency without measurements.

Revisit the password KDF and threat model if EnvShelf becomes a public-facing/multi-tenant service, its authentication or data exposure risk changes, or measured bcrypt latency/CPU is unacceptable. Prefer review of a memory-hard profile if the resource budget permits; changes to stored credentials or migration policy require a separate explicit decision. No broader Phase 07 acceptance or production-release authorization follows from this record.


## CI regression correction

Foundation run [50516127869](https://github.com/valuetodays/envshelf/actions/runs/50516127869) failed in `TestPhaseTwoUpgrade` and `TestUpgradedCLI`. Both seeded Argon2id credentials but expected successful authentication/recovery, conflicting with the approved no-legacy-password-compatibility decision. The revised tests retain original historical Argon2id schema fixtures and explicitly verify rejection by startup, recovery, snapshot validation and password authentication, while still testing unchanged schema-migration data/session preservation. A separate compatible bcrypt fixture on schema 002 verifies successful migration, login and real terminal CLI recovery. No application compatibility policy or test gate is relaxed. Hosted rerun pending.


## Post-merge race test time budget

Main CI [50519538837](https://github.com/valuetodays/envshelf/actions/runs/50519538837) timed out in the HTTP API package at 600.035 seconds during bcrypt cost-12 verification under race instrumentation. PR CI [50517135409](https://github.com/valuetodays/envshelf/actions/runs/50517135409) passed the same race package in 581.337 seconds. No race report was observed; the timed-out run is not evidence of a successful race check. Set a 15-minute per-package Go race timeout and a 20-minute Actions step limit; retain every package/test, the race detector, normal Go test timeout, authentication cost and CI Gate. This is a bounded test-runner budget adjustment, not a runtime security or performance change. Full hosted revalidation pending.


## Owner trial acceptance (2026-12-20)

Owner confirmed on 2026-12-20 that login on the new trial no longer produces the large memory increase. Tag `v-trial-20261220-01` resolves to `e38349efb62c4239fef22ea135970642445f6b0e` (PR #36 merge); [main CI 50523727830](https://github.com/valuetodays/envshelf/actions/runs/50523727830) passed 6/6 including Linux race detection, and [Docker Hub publication 50528766710](https://github.com/valuetodays/envshelf/actions/runs/50528766710) succeeded. Owner-provided Grafana screenshot: scrape UP, displayed uptime 8 hours, process RSS 18.16 MiB, 8 goroutines and SQLite file 112 KiB. The 24-hour graph shows earlier peaks near 80 MiB and a subsequent comparatively stable approximately 16–19 MiB band. Owner reports successful login without the previous large RSS spike. This is a scoped owner acceptance of the login-memory symptom, not a controlled benchmark: exact deployment/login timestamps, sample interval, peak between scrapes, concurrent login, Go heap, request latency and CPU cost are not independently established by the screenshot. Do not infer an exact percentage reduction, long-term absence of leaks, full Phase 07/AC04/AC06 acceptance or production readiness. Keep the current trial in use; remaining planned verification stays paused unless explicitly resumed.
