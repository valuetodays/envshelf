# P04.02 strict parser verification

Owner authorization 2026-12-15. Base 99ca5f5e06ca893d9fe4e9fad381f6621e56cd39. Implementation and local automated verification complete. Review and independent EXP-04.02 pending. P04.03 and later work remain unstarted.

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

On Windows amd64 with Go 1.26.12, gofmt completed and listed no unformatted parser files. After retrying with build cache access, `go vet ./...` and `go test -count=1 ./...` passed including the updated PAR03, PAR07 and PAR14 assertions above. The same 30-second FuzzParse command passed in 31.071 seconds with two workers, 118 baseline inputs (20 fixed seeds plus cached inputs), 1,484,019 executions and 17 new interesting inputs. No failing reproducer. Local `go test -race -count=1 ./...` could not start because cgo was unavailable. Verify race separately in the Foundation Linux job.

## Independent EXP-04.02

From the reviewed checkout root on a Docker host, record git rev-parse HEAD and inspect the fixed fixtures in backend/internal/dotenv/parser_test.go. Run the isolated test entry point with the deploy/Dockerfile pin. Docker may pull the image first.

```sh
docker run --rm --network none -v "$PWD:/src:ro" -w /src \
  golang:1.26.12-alpine@sha256:d8fb4fff81351d1107e8cf6e1e542e556dcb78bb55e70631c65813e4a4e685dd \
  go test -count=1 -v -run '^TestExperiment$' ./backend/internal/dotenv
```

Confirm all PAR01–15 subtests pass, final PASS and exit 0. Retain SHA, platform and output for owner review. No host Go, service, volume data or credentials required. PAR16 is the separate engineering fuzz run above.
