#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
run_case() {
  local expected="$1"
  shift
  if env RUNNER_OS=Linux PERF=false MEASUREMENTS=false ACTIVITY_EXPERIMENT=skipped TRANSACTION_EXPERIMENT=skipped CPU_EXPERIMENT=skipped BULK_EXPERIMENT=skipped BROWSER=false LINUX=false WINDOWS=false UI=false GO_CHECKS=skipped UI_BUILD=skipped EMBEDDED=skipped CHROME=skipped CHECKS=skipped NATIVE=skipped PUBLISHED=skipped "$@" bash "$root/check-perf-browser.sh"; then
    test "$expected" = pass
  else
    test "$expected" = fail
  fi
}
run_case pass
run_case pass PERF=true CHECKS=success PUBLISHED=success
run_case pass RUNNER_OS=Windows PERF=true CHECKS=success
run_case pass PERF=true BROWSER=true LINUX=true WINDOWS=true GO_CHECKS=success UI_BUILD=success EMBEDDED=success CHROME=success CHECKS=success NATIVE=success
run_case pass RUNNER_OS=Windows BROWSER=true LINUX=true WINDOWS=true GO_CHECKS=success UI_BUILD=success EMBEDDED=success CHROME=success CHECKS=success NATIVE=success
run_case pass PERF=true LINUX=true GO_CHECKS=success UI_BUILD=success EMBEDDED=success CHECKS=success NATIVE=success
run_case pass RUNNER_OS=Windows PERF=true LINUX=true CHECKS=success
run_case fail PERF=true CHECKS=success
run_case fail RUNNER_OS=Windows PERF=true
run_case fail PERF=true CHECKS=success PUBLISHED=failure
run_case fail BROWSER=true LINUX=true WINDOWS=true CHECKS=success
run_case fail PERF=
run_case fail PUBLISHED=success
run_case pass UI=true UI_BUILD=success EMBEDDED=success CHROME=success
run_case pass RUNNER_OS=Windows UI=true UI_BUILD=success EMBEDDED=success CHROME=success
run_case pass UI=true PERF=true UI_BUILD=success EMBEDDED=success CHROME=success CHECKS=success NATIVE=success
run_case pass RUNNER_OS=Windows UI=true PERF=true UI_BUILD=success EMBEDDED=success CHROME=success CHECKS=success NATIVE=success
run_case pass LINUX=true GO_CHECKS=success UI_BUILD=success EMBEDDED=success
run_case fail UI=true UI_BUILD=success EMBEDDED=success
run_case fail UI=true UI_BUILD=success CHROME=success
run_case fail UI=true EMBEDDED=success CHROME=success
run_case fail UI=true UI_BUILD=success EMBEDDED=success CHROME=failure
run_case fail UI=true UI_BUILD=success EMBEDDED=success CHROME=success CHECKS=success
run_case fail UI=true PERF=true UI_BUILD=success EMBEDDED=success CHROME=success CHECKS=success NATIVE=success PUBLISHED=success
run_case fail UI=
run_case fail UI=true UI_BUILD=success EMBEDDED=success CHROME=
run_case fail UI=true UI_BUILD=success EMBEDDED=success CHROME=success GO_CHECKS=success
run_case fail LINUX=true UI_BUILD=success EMBEDDED=success
run_case pass MEASUREMENTS=true LINUX=true GO_CHECKS=success UI_BUILD=success EMBEDDED=success ACTIVITY_EXPERIMENT=success TRANSACTION_EXPERIMENT=success CPU_EXPERIMENT=success BULK_EXPERIMENT=success
run_case fail MEASUREMENTS=true LINUX=true GO_CHECKS=success UI_BUILD=success EMBEDDED=success
run_case fail MEASUREMENTS=false ACTIVITY_EXPERIMENT=success
run_case fail MEASUREMENTS=
run_case pass RUNNER_OS=Windows MEASUREMENTS=true LINUX=true
echo 'PASS: 33 UI/browser driver and diagnostic gate cases'
