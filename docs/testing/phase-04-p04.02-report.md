# P04.02 strict parser verification

Owner authorization and final acceptance: 2026-12-15. Implementation base: `99ca5f5e06ca893d9fe4e9fad381f6621e56cd39`. Parser implementation and final code review completed on `11e41f451d6892ed84f465970d675f901de07c24`. Owner-run EXP-04.02 passed. Final technical review and P04.02 acceptance are closed. P04.03 and later work remain unstarted and unauthorized.

## Behavior

backend/internal/dotenv/parser.go checks original size, UTF-8 and NUL before stripping one BOM. A forward cursor scans the header, RHS, quoted or unquoted bytes, suffix and record separator. Only physical LF advances the line. Quoted output stops growing at 64 KiB while scanning continues to the closing delimiter. Invalid headers with an equals sign still consume quoted continuations. No runtime evaluation or collection capacity checks occur.

Any error discards the map. Only validated keys enter diagnostics. The first definition uses the record start. Unterminated quotes point to the opening line. Other syntax errors use the offending physical line. Incomplete signals that syntax scanning stopped for invalid bytes, oversized input, assignment 1001 or an unclosed quote. Truncated signals an observed error beyond 100. Assignment counting includes malformed headers with equals. A terminal double-quote backslash reports both invalid escape and unclosed quote.

## Windows amd64 results

Go 1.26.12 from bin/p03/go/bin. TestExperiment in parser_test.go compares complete key sets and fixed UTF-8 hex, or exact diagnostics and nil values. Each row passed. Subtest names start with the ID except FuzzParse.

| ID | Observed assertion |
| --- | --- |
| PAR01 | One BOM removed, inner BOM preserved, second leading BOM rejected. Invalid UTF-8 and NUL reported on line 2. |
| PAR02 | LF, CRLF and EOF separated records. Bare CR failed in data and comment. |
| PAR03 | Case and underscore preserved, 128 accepted, 129 and leading digit rejected. Both `proto` and `__proto__` imported with respective value bytes `61` and `62`. |
| PAR04 | Lowercase prefix with tabs accepted, export and exportB keys preserved, uppercase prefix rejected. |
| PAR05 | Unicode spaces and combining bytes preserved, non-ASCII key padding rejected. |
| PAR06 | Empty and horizontal-only values stayed empty across CRLF and EOF. |
| PAR07 | Immediate hash literal, spaced hash comment, adjacent hash after either closing quote rejected. Single-quoted `雪 #x` and double-quoted `y #雪` preserved the full UTF-8 bytes `e99baa202378` and `792023e99baa`. |
| PAR08 | Literal backslashes, interior quotes and backtick survived. |
| PAR09 | Five escapes decoded to 0a0d095c22. Unknown escape on physical line 2 rejected. |
| PAR10 | Single and double quotes retained 610d620a630d0a64 and 0d0a0a0d. |
| PAR11 | Equal multiline duplicate at 4 cited 2. Different duplicate at 2 cited 1. |
| PAR12 | Bare, colon, leading backtick and multiline suffix failed with fixed diagnostics. |
| PAR13 | References, command syntax and leading zeros stayed literal. |
| PAR14 | 8 MiB including BOM, 65536 decoded bytes and 1000 assignments passed. One over each failed. 17 full values passed together. On line 1001, `TOO_MANY_ASSIGNMENTS` included `K1000` for a valid key and an empty key for `invalid-key`. Both returned nil values and marked scanning incomplete. |
| PAR15 | 99/100/101 returned 99/100/100 with only 101 truncated. Invalid multiline key recovery exposed no continuation. Unclosed quotes set incomplete. |
| PAR16 | FuzzParse passed determinism, line bounds, key/value validity, error and map limits and atomic failure checks. |

## Reproduction

```sh
gofmt -w backend/internal/dotenv
go mod verify
go mod tidy -diff
gofmt -l backend
go vet ./...
go test -count=1 ./...
go test -count=1 ./backend/internal/dotenv -run '^TestExperiment$' -cover
go test ./backend/internal/dotenv -run '^$' -fuzz '^FuzzParse$' -fuzztime=30s -parallel=2 -timeout=2m
go test -race -count=1 ./...
```

Initial sandbox cache access failed. After cache access, verification, tidy, formatting, vet and all ordinary tests passed. Experiment coverage 98.6% of statements. Fuzz budget 30 seconds, elapsed 31.039 seconds, two workers, 1,166,754 executions, 98 new interesting inputs, no failure. Baseline 18 seeds from 11 fixed success fixtures plus empty, invalid byte, NUL, open single quote, dangling escape, duplicate and 101 malformed lines. Go random mutations vary. Replay the seed corpus with go test -run '^FuzzParse$' ./backend/internal/dotenv. No failing reproducer.

Local race could not start because cgo was unavailable. Docker CLI absent. Check the Foundation push run for this commit for hosted Ubuntu 24.04, Windows 2025, Linux race, UI, browser, native smoke and Docker recreation results. Hosted status is separate from the Windows results above.

## Review follow-up on a871aec4a60e20d279bd9bf041d9308bd87a0199

On Windows amd64 with Go 1.26.12, gofmt completed and listed no unformatted parser files. After retrying with build cache access, `go vet ./...` and `go test -count=1 ./...` passed including the updated PAR03, PAR07 and PAR14 assertions above.

### Windows fuzz verification (PAR16)

The same 30-second FuzzParse command passed in 31.071 seconds with two workers, 118 baseline inputs (20 fixed seeds plus cached inputs), 1,484,019 executions and 17 new interesting inputs. No failing reproducer. Local `go test -race -count=1 ./...` could not start because cgo was unavailable. The Foundation Linux job passed race detection.

## Automated CI

[Foundation run 49519424035](https://github.com/valuetodays/envshelf/actions/runs/49519424035) passed for implementation commit `11e41f451d6892ed84f465970d675f901de07c24` on Ubuntu 24.04 and Windows 2025. Race detection passed on Linux and was skipped on Windows.

## Owner-run EXP-04.02

**Owner Verified / PASS** on 2026-12-15. The owner ran the fixed fixtures on an Ubuntu VM running Linux `6.8.0-155-generic` (`x86_64`). Docker reported `linux/x86_64`. The owner confirmed the pinned image platform was `linux/amd64`. The container used no external network and mounted the repository read-only at `/src`.

Git HEAD before the run was `11e41f451d6892ed84f465970d675f901de07c24`.

```sh
docker run --rm --network none \
  -v "$PWD:/src:ro" \
  -w /src \
  golang:1.26.12-alpine@sha256:d8fb4fff81351d1107e8cf6e1e542e556dcb78bb55e70631c65813e4a4e685dd \
  go test -count=1 -v -run '^TestExperiment$' ./backend/internal/dotenv
```

`TestExperiment` and every fixed subtest for PAR01–PAR15 passed in 0.079s. The command exited with code 0 and produced no failing samples. Git HEAD remained `11e41f451d6892ed84f465970d675f901de07c24` after the run. The working tree was clean (`git status --short` produced no output).

The owner ran only `TestExperiment`. PAR16 comes from the separate Windows FuzzParse run described above.


## Final technical review and P04.02 closure

**P04.02 accepted and closed on 2026-12-15.** This is acceptance of the P04.02 implementation increment only; it does not accept Phase 04 as a whole or close gate AC04.

### Reviewed implementation

- Final reviewed parser implementation: `11e41f451d6892ed84f465970d675f901de07c24`.
- The follow-up preserves a validated Key in the 1001st-assignment diagnostic, adds quoted-hash regression cases and confirms `__proto__` remains a valid imported key.
- The follow-up did not change the approved grammar, resource limits, recovery contract or product decisions.
- No third-party parser dependency was introduced. Migrations 001–004 remain unchanged.
- P04.03 and later increments were not implemented.

### Acceptance evidence

- **PAR01–PAR15:** Windows automated evidence and the owner's independent Ubuntu Docker `TestExperiment` run passed. The owner-run experiment executed all fixed PAR01–PAR15 subtests on Linux/amd64 with Go 1.26.12 Alpine, `--network none`, and the repository mounted read-only. Runtime was 0.079 seconds; exit code 0. Exact command, image digest, environment and verified HEAD are recorded above.
- **PAR16:** Separate Windows amd64 Go 1.26.12 `FuzzParse` run passed for 30 seconds, with 1,484,019 executions, 17 new interesting inputs and no failing reproducer. This was not part of the Ubuntu `TestExperiment` command.
- **Implementation CI:** [Run 49519424035](https://github.com/valuetodays/envshelf/actions/runs/49519424035) passed for implementation commit `11e41f451d6892ed84f465970d675f901de07c24` on Ubuntu 24.04 and Windows 2025.
- **Final hosted CI:** [Run 49522115629](https://github.com/valuetodays/envshelf/actions/runs/49522115629) passed for documentation-closure commit `fea5b0f488672ceca05c67e7bc39cf72107db318` on Ubuntu 24.04 and Windows 2025. Ubuntu executed Go vet, full Go tests, race tests, build, native smoke, browser checks and Docker build/recreation. Windows executed Go vet, full Go tests, build, native smoke and browser checks. Windows race and Docker jobs were skipped by workflow configuration; Linux supplied those checks.
- The final CI run validates the code at the same reviewed implementation SHA; the closure commit changes documentation only.

### Scope boundary after acceptance

P04.02 is closed. Phase 04 remains open because P04.03–P04.08 and the overall AC04 gate remain pending. P04.03 Serializer is the next planned increment, but it has **not started and is not authorized**. Wait for explicit owner authorization before beginning P04.03 research, implementation or experiments.
