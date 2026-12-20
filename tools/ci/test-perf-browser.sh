#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
run_case() {
  local expected="$1"
  shift
  if env RUNNER_OS=Linux PERF=false BROWSER=false LINUX=false WINDOWS=false CHECKS=skipped NATIVE=skipped PUBLISHED=skipped "$@" bash "$root/check-perf-browser.sh"; then
    test "$expected" = pass
  else
    test "$expected" = fail
  fi
}
run_case pass
run_case pass PERF=true CHECKS=success PUBLISHED=success
run_case pass RUNNER_OS=Windows PERF=true CHECKS=success
run_case pass PERF=true BROWSER=true LINUX=true WINDOWS=true CHECKS=success NATIVE=success
run_case pass RUNNER_OS=Windows BROWSER=true LINUX=true WINDOWS=true CHECKS=success NATIVE=success
run_case pass PERF=true LINUX=true CHECKS=success NATIVE=success
run_case pass RUNNER_OS=Windows PERF=true LINUX=true CHECKS=success
run_case fail PERF=true CHECKS=success
run_case fail RUNNER_OS=Windows PERF=true
run_case fail PERF=true CHECKS=success PUBLISHED=failure
run_case fail BROWSER=true LINUX=true WINDOWS=true CHECKS=success
run_case fail PERF=
run_case fail PUBLISHED=success
echo 'PASS: 13 browser driver gate cases'
