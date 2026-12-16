# P04.03 Compatible Dotenv verification

Authorized 2026-12-16. Owner-run EXP-04.03 completed on 2026-12-16 at commit `2540d0a0402b913e675a195a8561e278b194a405`; independent evidence is verified below. P04.03 was formally accepted by the owner on 2026-12-16 after review of the independent EXP-04.03 evidence. P04.03 is closed; Phase 04 and AC04 remain open. P04.04 is unauthorized. Phase 04 and AC04 remain open. P04.04 is unauthorized.

## PR #2 review follow-up

Implementation HEAD `8fa5d8a354820db198f1f59a4f3d99b292625ead` passed [push CI 49713465083](https://github.com/valuetodays/envshelf/actions/runs/49713465083) and [PR CI 49713471551](https://github.com/valuetodays/envshelf/actions/runs/49713471551). The latest branch HEAD before this evidence update is `2540d0a0402b913e675a195a8561e278b194a405`; its [push CI 49713832958](https://github.com/valuetodays/envshelf/actions/runs/49713832958) and [PR CI 49713838875](https://github.com/valuetodays/envshelf/actions/runs/49713838875) both passed all jobs on source commit `2540d0a0402b913e675a195a8561e278b194a405`. PR #2 contains the formal acceptance documentation and is undergoing final-head CI before merge.

TestSerializeDiagnosticLimit passed on Windows with 1,000 simultaneous five-error entries plus aggregate overflow: 5,002 diagnostics exactly fill the configured cap. The next diagnostic replaces the final slot with `DIAGNOSTICS_TRUNCATED`. The test also checks 50,000 invalid values. The original 2,003-error assertion remains intact. Full Go tests, formatting, module verification, tidy diff, vet, build and native smoke passed again.

EXP-04.03 emits START and SUCCESS or FAILED. Both reports record RFC 3339 UTC start and end instants to milliseconds and total elapsed seconds measured with a monotonic clock through cleanup. A local missing-Docker failure-path test verified the two timestamps, nonnegative duration and absence of SUCCESS. Historical runs below predate this change. Original research maps remain unavailable here. CI uses the explicitly reconstructed corpus plus new synthetic probes. Inventorying historical files does not make them part of that corpus.

[EXP-04.03 job 153139404226](https://github.com/valuetodays/envshelf/actions/runs/49713471551/job/153139404226) passed with START at `2026-12-16T03:51:45.039Z` and SUCCESS at `2026-12-16T03:53:32.820Z` (107.781 seconds). The new diagnostic limit test passed in 0.10 seconds. Both 30-second fuzz targets passed with 19,280 serializer and 458,247 parser executions. [Experiment files](https://github.com/valuetodays/envshelf/actions/runs/49713471551/artifacts/16960378321) include result.json and report.md.

## Owner independent EXP-04.03 (2026-12-16)

The owner ran `./tools/exp-04.03/run.sh` on the independent Linux amd64 VM `vm-peer1`, using source commit `2540d0a0402b913e675a195a8561e278b194a405`. The terminal transcript and uploaded evidence archive agree on START `2026-12-16T04:27:00.898Z`, SUCCESS `2026-12-16T04:29:18.824Z`, and monotonic duration `137.927 s` (wall-clock difference 137.926 s).

- Runtime versions: Docker Engine 29.10.1; Compose 5.8.1; Go 1.26.12 linux/amd64; Node 24.24.0; npm 11.21.3; dotenv 18.0.10.
- Both pinned image digests were pulled and inspected successfully. The runner recorded 58 commands; all 58 exit codes were zero.
- `consumer-results.json`: 14 positive fixture groups × 7 observation modes = 98 exact comparisons. CON01–CON06 cover the six required consumer entrypoints; CON06env is the additional dotenv.config process-environment observation. Every comparison has zero missing, extra or changed keys/values.
- The Go suite passed, including the six rejected fixture maps and serializer/parser tests. FuzzSerialize passed 1,460,709 executions (95 new interesting inputs); FuzzParse passed 1,160,739 executions (89 new interesting inputs). No failure or minimized reproducer was recorded.
- All seven files listed in `sha256.txt` matched their SHA-256 digests. Uploaded archive SHA-256: `9634740b8e8bccb08ec868ddcb5829e3329f4dad1c962ccf734e1a8d65d7798e`.

The manifest explicitly records provenance `Reconstructed + synthetic` and an empty historical inventory. This run therefore verifies the committed reconstructed/synthetic corpus; it does not claim byte-identical replay of the unavailable original RES-04.02 fixtures. The uploaded archive was provided as owner-supplied evidence for this review.

## Formal owner acceptance (2026-12-16)

The owner explicitly confirmed acceptance after reviewing the uploaded independent EXP-04.03 archive and its verified results. Acceptance covers P04.03 SER01–SER16 and the serializer-level RT evidence applicable to this increment. The independent run used source commit `2540d0a0402b913e675a195a8561e278b194a405`; the uploaded archive SHA-256 is recorded above.

This acceptance closes P04.03 only. It does not close Phase 04 / AC04, accept later application-level import/export criteria, or authorize P04.04. RT06 (browser download/Copy All/API integration) and full application-level round-trip remain assigned to the later integration work as already stated in the matrix.

## Baseline and scope

Fetched main was `0b17e40d314fa58fbfb10329aaf3d511bbc64f92`, identical to the specified baseline. Main [CI](https://github.com/valuetodays/envshelf/actions/runs/49524141635) passed. Kickoff HEAD was `c1e8d58e2c20dc6eef272fdd68d195c2989126cd`. P04.02 closure stands. No parser, migrations, storage, HTTP or UI changes.

[Serialize](../../backend/internal/dotenv/serializer.go) sorts raw keys, checks the entire map, chooses literal delimiters and verifies Parse against the input before returning bytes. Empty success has a non-nil zero-length slice. Failure has nil bytes. Diagnostics omit malformed identifiers and use fixed codes. The 5,002-slot limit allows five per variable (key, size, UTF-8, NUL, CR or unsupported encoding) plus count and aggregate checks. All diagnostics fit within the 1,000-variable limit. Exactly 5,002 are retained. On overflow the first 5,001 remain and the final slot becomes DIAGNOSTICS_TRUNCATED with no key. Validation still covers every entry and returns nil bytes. Sorting still uses space proportional to the input key count. Production uses only the Go standard library.

## Automated evidence

Production and [unit tests](../../backend/internal/dotenv/serializer_test.go) at `4dd593eb9df8a8ff9c5a77045f0e04008970cfc4` were unchanged on the verified CI revision. Local Windows amd64 Go 1.26.12 passed `go mod verify`, `go mod tidy -diff`, `gofmt -l backend` (empty), `go vet ./...`, `go test -count=1 ./...` and `go test -cover ./backend/internal/dotenv` (98.2% statements for the package). An initial expected string omitted its closing single quote. Corrected the literal and reran the suite. Local `go build -mod=readonly -trimpath -o bin/exp403.exe ./backend/cmd/envshelf` with existing embedded assets and `./deploy/smoke.ps1 -Binary bin/exp403.exe` passed all startup, database hash and log checks. Windows CGO was disabled and Docker unavailable. Local negative runner check exited 1 without Docker. External synthetic-map admission and runtime-key refusal passed targeted Python checks.

| Rows | Assertions verified |
| --- | --- |
| SER01–06, SER08–09 | TestSerializeBytes compares literal bytes for sorted case, normalization, empty RHS/map, mixed quotes, dollars, paths, trailing slash, multiline and adjacent assignments. |
| SER07 | TestSerializeBoundaries compares both edges and control neighbors. Space adds 403 real-consumer records including internal characters and compound syntax. |
| SER10–12 | TestSerializeReject checks exact ordered reasons for simultaneous failures, invalid identifiers, CR/CRLF, unrepresentable text and legal object-like keys. TestSerializeCapacity retains 2,003 errors for 1,001 malformed records. |
| SER13 | TestSerializeCapacity checks 65,536 and 1,048,576 UTF-8 bytes, 1,000 entries and each overflow. C05–07 exercise positive limits in containers. |
| SER15, RT01–05, RT07 | checkExport verifies the independent map, reverse insertion, unchanged inputs, nil failure output, parser flags, exact reserialization and SHA-256 including empty and maximum cases. TestConsumerMaps adds shuffle seed 403. Full Replace All, persistence and delivery remain pending. RT06 has no application evidence here. |
| SER16 | FuzzSerialize applies checkExport to arbitrary key/value pairs between sentinels. Sixteen fixed seeds cover valid/invalid encoding, controls, syntax, CRLF, BOM and normalization. |

Windows commands below passed with 1,069,214 serializer executions (103 baseline inputs including cache, 17 new interesting) and 260,716 parser executions (135 baseline, 14 new). No failures or minimized reproducers.

```sh
go test ./backend/internal/dotenv -run '^$' -fuzz '^FuzzSerialize$' -fuzztime 30s -parallel 4
go test ./backend/internal/dotenv -run '^$' -fuzz '^FuzzParse$' -fuzztime 15s -parallel 4
```

## Consumer evidence

See the owner-run evidence above and [runner instructions](../../tools/exp-04.03/README.md), [expected maps](../../tools/exp-04.03/fixtures.py) and [hashes](../../tools/exp-04.03/reconstructed.json). The expected-map hashes come from the independent definitions. Output hashes freeze the production serializer results for comparison.

Repository history and accessible local files contained no original RES-04.02 raw corpus. C01–10 and N01 are **Reconstructed** from the [research tables](../research/res-04.02-dotenv-serialization-research.md). C01 covers V01–37 except V28/29/34/35, which form N01. Historical 33/37 and 9/10 observations remain separate. No byte-identical historical replay claimed. The runner inventories old directories read-only and checks recognized SHA-256 lists. It never executes recovered scripts.

- Docker Engine 29.10.1, Compose v5.8.1, Node 24.24.0, npm 11.21.3, dotenv 18.0.10 (BSD-2-Clause, test only, integrity locked).
- `node:24.24.0-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4`
- `golang@sha256:d8fb4fff81351d1107e8cf6e1e542e556dcb78bb55e70631c65813e4a4e685dd`

[First CI](https://github.com/valuetodays/envshelf/actions/runs/49710542508) failed before consumption because the hosted apt sources lacked these Docker packages. The workflow now verifies SHA-256 against Docker's Ubuntu Noble package index before installing the exact binaries on a disposable runner. [Run 49710731622](https://github.com/valuetodays/envshelf/actions/runs/49710731622) at `ccdd41165e80e258626424c0a3253a1305cfd7fe` passed all three jobs. [Consumer artifact](https://github.com/valuetodays/envshelf/actions/runs/49710731622/artifacts/16959383511) covers the first 13 positive maps, six negative maps and both bounded fuzz targets. The Ubuntu and Windows jobs ran clean npm ci, typecheck, build, Go checks, embedded build, native smoke and Chrome. Ubuntu also passed race detection and Docker build/recreation.

### SER14 and final experiment revision

[Hosted job 153131617824](https://github.com/valuetodays/envshelf/actions/runs/49711113858/job/153131617824) at `5288cf620bfd5a0dee1e2366a271f454991eeacd` passed on Ubuntu 24.04 with the pinned Linux amd64 containers. [Download structured evidence](https://github.com/valuetodays/envshelf/actions/runs/49711113858/artifacts/16959901124). The runner verified the committed hashes and all 14 positive groups across CON01–06 (84 entrypoint checks plus 14 config environment checks). All six negative maps returned no bytes. C07 output SHA-256 was `b514cff44851822042f30a15844f5a49eff4a744eb9d3526864eb98846cc6c98`. Runtime used a fixed PATH, empty NODE_OPTIONS and COMPOSE_PARALLEL_LIMIT=2. These constants exercise safe startup only.

In the Go container, `go test -v -count=1 .` passed. Each fuzz run used `go test -run=^$ -parallel=2 -fuzz=^TARGET$ -fuzztime=30s .`. FuzzSerialize had 16 seeds and 652,554 executions. FuzzParse had 20 seeds and 608,226 executions. Both passed with no failing reproducers.

## Predicate evidence and limits

[Node 24.24.0](https://github.com/nodejs/node/blob/v24.24.0/src/node_dotenv.cc) trims space, TAB and LF and removes CR. [Compose v5.8.1](https://github.com/docker/compose/blob/v5.8.1/go.mod) pins [compose-go v2.17.0](https://github.com/compose-spec/compose-go/blob/v2.17.0/dotenv/parser.go), whose leading set includes VT, FF, NEL and NBSP and whose unquoted right trim uses unicode.IsSpace. The locked npm distribution's dist/index.cjs default parser uses JavaScript trim including FEFF. The guard combines Unicode White_Space with FEFF. Neighbor probes U+001C–001F, U+180E and U+200B stay unquoted when otherwise eligible.

A direct dotenv 18.0.10 probe on local Node 24.23.0 exposed multiline quote removal within unquoted values such as `x\u2028"a"` (actual separator). Matching apostrophes and backticks also disappeared. The unquoted branch now tracks matching delimiters across JavaScript line boundaries and retries the approved quoted forms. Separators verifies these cases on all pinned consumers. Combinations with no safe remaining form fail closed. No loss observed in reconstructed positive cases.

CON01 observes explicit mappings and ES_PROBE_EXTRA only. CON02 compares the service environment after baseline subtraction. CON03 uses an empty child environment, CON04/05 compare returned maps and CON06 checks both parsed and process maps. Compatibility is finite and assumes clean, non-conflicting runtime settings. No shell, arbitrary startup-option or universal dialect guarantee.
