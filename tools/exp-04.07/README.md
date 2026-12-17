# EXP-04.07 — Global runtime IP whitelist

Run on Linux amd64 with Docker, Git and Python 3.12+ from a clean committed checkout:

```sh
./tools/exp-04.07/run.sh
```

The runner archives the exact committed source, builds the pinned runtime and lab images, runs the complete Go suite in an isolated container and executes an actual Chrome and Nginx probe. Nginx is pinned to its Linux amd64 image manifest and joins the lab's disconnected network namespace. No external client requests, host ports, existing data volumes or owner credentials are used. The proxy connects from 127.0.0.2; allowed and denied clients use 127.0.0.1 and 127.0.0.3. These loopback addresses are intentionally isolated test fixtures, not a recommended production topology. The direct IPv6 path is tested if the isolated environment can bind ::1; otherwise the result explicitly records the reason.

The probe tests Web editing, self-lockout prevention, policy revision and refresh, direct and actual proxy paths, spoofed headers, every-path admission, valid Bearer export gating, restart, original-key offline recovery, wrong-key denial and retained rules. Go tests cover canonicalization, maximum rules, policy transaction/audit rollback and concurrent publication.

Evidence is emitted under local-reports/exp407-*: source and fixture hashes, image IDs and versions, command results, probe results, UTC start/end, duration through cleanup, report and internal SHA-256 checksums. A tar.gz archive and outer SHA-256 are printed. Synthetic credentials are redacted. A failed command or cleanup is a failure, not a pass. Performance acceptance remains P04.08. This script does not deploy to production.
