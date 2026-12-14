# Project progress

## Current state

The owner formally accepted Phase 01 and authorized [Phase 02](docs/tasks/phase-02-user-management.md) on 2026-12-14.

D01–D10 confirmed in product discussions and recorded in docs/product/03-product-decisions.md.
Phase 01 and 02 implementation sections describe current behavior. Later sections remain proposals. See the [development report and P01-AC01–15 matrix](docs/testing/phase-01-report.md).

| Phase | Status |
| --- | --- |
| 00 — design | Baseline delivered; owner authorized continuation |
| 01 — foundations | Owner accepted, all 15 criteria evidenced |
| 02 — users | Sections 13–14 implemented with local verification. Independent acceptance pending |
| 03 — core collections | Not started |
| 04 — import/export and tokens | Not started |
| 05 — operations | Not started |
| 06 — UX | Not started |
| 07 — quality | Not started |
| 08 — release | Not started |

## Evidence

- Repository initially contained README, MIT LICENSE and Go .gitignore.
- Phase 00 added design and acceptance documentation only (17237aa2b9a70c40ea877e70d6343659caeb4e1d).
- Owner authorized continuation and requested that the Phase 01 instructions be maintained in the repository. This is not a claim that every technical design proposal was individually accepted.
- Go service, SQLite migrations and master key verification, embedded Vue status page, Docker packaging and CI implemented. See the [build instructions](README.md) and [configuration](docs/design/07-configuration.md).
- Phase 01 implementation `02d1829ca528e052a03bbaf03a32e41dd881fdaa`, based on `92e1f4dc1a98de480fbed2d10ebe712fc0a727f4`. A clean local clone rejected a backend-only build and then passed frontend-first installation, type checking, build, Go formatting, vet, normal and race tests, native smoke and Linux amd64 cross-build. Windows amd64 coverage was 89.0% across packages.
- The browser showed Connected and the native CLI and health checks passed. Invalid key inputs failed, and rejected database starts preserved the file. Gitleaks found no leaks. See the report for exact commands, tests, hashes and limitations.
- Hosted [Foundation CI run 49288329564](https://github.com/valuetodays/envshelf/actions/runs/49288329564) on `f42822c089a57c4dac2fd3ebc4f6ed38eeb41054` passed both Ubuntu and Windows jobs, including Linux native smoke and Docker build/recreation. The original developer report remains historical evidence.
- Owner Ubuntu build stalled during Go module download. Host probes: proxy.golang.org timed out after 10 seconds; goproxy.cn returned HTTP 200. Added optional build-time GOPROXY to Docker and Compose, with download tracing and unchanged integrity verification. Owner rerun on 76f1ecf231b89e85a948f7040c7eccef11ab3336 succeeded: dependency verification 4.4 s, Go build 15.2 s, container health/UID/graceful stop/recreation/persistence all passed. [CI run 49297463187](https://github.com/valuetodays/envshelf/actions/runs/49297463187) completed successfully. See the independent verification addendum in the Phase 01 report.
- Owner confirmed D02 revision: initialize ID 1 from ENVSHELF_USERNAME and ENVSHELF_PASSWORD at first account initialization only; allow own username/password changes; ignore bootstrap values on restart. No Setup page/API, forced change or deployment configuration cleanup. Retain local CLI password recovery. The task, design and planned acceptance checks were updated at 9e57828 before implementation.
- Phase 02 implemented migration 002, one-time bootstrap, authentication, sessions, equal user management, local recovery, audit events, English UI and OpenAPI. The [verification report](docs/testing/phase-02-report.md) maps all 14 checks. Clean clone of `2ac77b12bca3784ab91c2eee4cebe17b9c316949` passed Windows native smoke, Chrome, Go tests including race (88.3% aggregate statement coverage in the coverage run), local TLS proxy, Windows pseudo-console recovery and Linux amd64 cross-build. Docker execution and hosted CI remain unverified for this revision.
- On `a6d9f68d3b60ac2f19772d931374e64c22f6753b`, hosted [CI run 49306376597](https://github.com/valuetodays/envshelf/actions/runs/49306376597) passed both Ubuntu and Windows jobs, including Chrome and Linux Docker. The owner's independent EXP-01 Docker build and smoke also passed, including sign-in after recreation without bootstrap credentials. EXP-02 initialized a healthy container on port 18080; initial Docker memory snapshot 67.12 MiB, image disk usage 38.3 MB/content size 13.1 MB. These are observations, not formal performance acceptance. NAT browser access at http://192.168.180.200:18080 loaded the page and showed Connected, but account access was rejected under the existing HTTP origin policy. The owner approved explicit HTTP origin support; section 12 of the Phase 02 task records the correction. Runtime changes and retests were pending at that checkpoint.
- The [section 12 correction](docs/testing/phase-02-report.md#phase-02-http-origin-correction) at `d1c059922c9b3f522cbd831fbeb697a46ea112ae` adds exact HTTP origins alongside HTTPS, retains loopback defaults and derives Secure from the external scheme. A clean Windows clone passed frontend checks, Go tests including race, native smoke, Chrome on loopback and the reported VM origin through a local proxy, and Linux amd64 cross-compilation. Separate local TLS checks passed. Aggregate Go statement coverage was 88.6%. Docker, hosted CI, real NAT and Linux interactive recovery remain unverified for the correction.
- Hosted [CI run 49311949188](https://github.com/valuetodays/envshelf/actions/runs/49311949188) on d78f5351f0ad785f26e4a6d7f99a3998d8cf23df passed Windows/Ubuntu, Chrome and Linux Docker/race. Independent NAT browser login, ordinary-user creation/sign-in, protected controls, peer management and owner-confirmed disable/session invalidation passed. The exact corrected deployed image revision was not separately attested. Password paste rejection (manual typing succeeds) and an unsuccessful initial Linux interactive recovery attempt are recorded in the Phase 02 report; causes not established. Self-credential change/restart and successful Linux interactive recovery remain to be confirmed.
- Owner clarified that the apparent wrong-account rename was performed while signed in as test01; protected account subsequently renamed to admin03 successfully and retained Protected/You indicators. Owner requested explicit current username in the self-rename dialog; section 13 records the pending UI correction. Owner subsequently confirmed the admin03 screenshot was taken after container restart, establishing username persistence and retention of protected status. Password-change persistence and successful interactive Linux recovery remain unconfirmed.
- Owner requested explicit password length guidance in Web and CLI after a six-character test password was rejected. Section 14 records the follow-up usability correction, including targeted error messages and paste investigation. Owner subsequently revised the new-password policy to require 12–128 Unicode code points, at most 256 UTF-8 bytes, ASCII uppercase/lowercase/digit, with special characters recommended but optional. Legacy credentials remain usable; no forced reset. Web/CLI guidance and regression tests must reflect this decision. Implementation was pending at that checkpoint.
- Implemented Phase 02 sections 13–14 from `66da1cc`. Self-rename shows the current identity. All five new-password paths share one policy. Login and current-password verification retain legacy compatibility. Added live Web guidance, keyboard paste checks, safe startup diagnostics and bounded hidden recovery retries. See the [correction evidence](docs/testing/phase-02-report.md#phase-02-account-and-password-correction). No product decision, schema or Argon2id changes.
- A clean local clone of `6f843995041172bf9fcfd176f4953f6f429bf61d` passed frontend install, typecheck and build, Go checks including race, native smoke, both Chrome runs, the older-backend upgrade exercise, Windows hidden recovery and Linux cross-compilation. Keyboard paste preserved valid Unicode, punctuation and spaces. The original paste failure remains unexplained. The Linux terminal test compiled only. Docker recreation, interactive Linux recovery, real NAT and hosted CI remain unverified for this revision.
- Only the password KDF has been benchmarked. No overall performance or dotenv compatibility results exist yet.

## Next gate

Repeat self-rename, paste, password change and restart on the target VM. Verify the updated Docker smoke test and interactive recovery on Linux. Record independent Phase 02 acceptance before any Phase 03 work.
