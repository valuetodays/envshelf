#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
run_case() {
  local expected="$1"
  shift
  if env RUNNER_OS=Linux PERF=false MEASUREMENTS=false REGRESSION=false DRIVER_STANDARD=false RACE_REQUIRED=false PHASE05_REQUIRED=false PHASE05_RESULT=skipped DOCKER_REQUIRED=false DOCKER_RESULT=skipped NATIVE_REQUIRED=false NATIVE_RESULT=skipped BROWSER=false LINUX=false WINDOWS=false UI=false UI_BUILD=skipped EMBEDDED=skipped CHROME=skipped FIXTURE_DEPS=skipped NATIVE=skipped PUBLISHED=skipped "$@" bash "$root/check-perf-browser.sh"; then
    test "$expected" = pass
  else
    test "$expected" = fail
  fi
}
run_case pass
run_case pass PERF=true FIXTURE_DEPS=success PUBLISHED=success
run_case pass RUNNER_OS=Windows PERF=true
run_case pass PERF=true BROWSER=true LINUX=true WINDOWS=true UI_BUILD=success EMBEDDED=success CHROME=success FIXTURE_DEPS=success NATIVE=success
run_case pass RUNNER_OS=Windows BROWSER=true LINUX=true WINDOWS=true UI_BUILD=success EMBEDDED=success CHROME=success FIXTURE_DEPS=success NATIVE=success
run_case pass PERF=true LINUX=true UI_BUILD=success EMBEDDED=success FIXTURE_DEPS=success NATIVE=success
run_case pass RUNNER_OS=Windows PERF=true LINUX=true
run_case fail PERF=true FIXTURE_DEPS=success
run_case fail PERF=true FIXTURE_DEPS=success PUBLISHED=failure
run_case fail BROWSER=true LINUX=true WINDOWS=true FIXTURE_DEPS=success
run_case fail PERF=
run_case fail PUBLISHED=success
run_case pass UI=true UI_BUILD=success EMBEDDED=success CHROME=success
run_case pass RUNNER_OS=Windows UI=true UI_BUILD=success EMBEDDED=success CHROME=success
run_case pass UI=true PERF=true UI_BUILD=success EMBEDDED=success CHROME=success FIXTURE_DEPS=success NATIVE=success
run_case pass RUNNER_OS=Windows UI=true PERF=true UI_BUILD=success EMBEDDED=success CHROME=success FIXTURE_DEPS=success NATIVE=success
run_case pass LINUX=true UI_BUILD=success EMBEDDED=success
run_case fail UI=true UI_BUILD=success EMBEDDED=success
run_case fail UI=true UI_BUILD=success CHROME=success
run_case fail UI=true EMBEDDED=success CHROME=success
run_case fail UI=true UI_BUILD=success EMBEDDED=success CHROME=failure
run_case fail UI=true UI_BUILD=success EMBEDDED=success CHROME=success FIXTURE_DEPS=success
run_case fail UI=true PERF=true UI_BUILD=success EMBEDDED=success CHROME=success FIXTURE_DEPS=success NATIVE=success PUBLISHED=success
run_case fail UI=
run_case fail UI=true UI_BUILD=success EMBEDDED=success CHROME=
run_case fail PERF=true PUBLISHED=success
run_case fail PERF=true LINUX=true UI_BUILD=success EMBEDDED=success NATIVE=success
run_case fail PERF=true LINUX=true UI_BUILD=success EMBEDDED=success FIXTURE_DEPS=success NATIVE=failure
run_case fail MEASUREMENTS=true
run_case fail MEASUREMENTS=
run_case fail REGRESSION=true
run_case fail RACE_REQUIRED=true
run_case fail DOCKER_REQUIRED=true LINUX=true UI_BUILD=success EMBEDDED=success
run_case pass DOCKER_REQUIRED=true DOCKER_RESULT=success LINUX=true UI_BUILD=success EMBEDDED=success
run_case fail NATIVE_REQUIRED=true LINUX=true UI_BUILD=success EMBEDDED=success
run_case pass NATIVE_REQUIRED=true NATIVE_RESULT=success LINUX=true UI_BUILD=success EMBEDDED=success
run_case pass REGRESSION=true DRIVER_STANDARD=true RACE_REQUIRED=true PHASE05_REQUIRED=true PHASE05_RESULT=success DOCKER_REQUIRED=true DOCKER_RESULT=success NATIVE_REQUIRED=true NATIVE_RESULT=success LINUX=true WINDOWS=true BROWSER=true PERF=true UI=true UI_BUILD=success EMBEDDED=success CHROME=success FIXTURE_DEPS=success NATIVE=success
run_case pass RUNNER_OS=Windows REGRESSION=true MEASUREMENTS=true DRIVER_STANDARD=true RACE_REQUIRED=true PHASE05_REQUIRED=true PHASE05_RESULT=success DOCKER_REQUIRED=true NATIVE_REQUIRED=true NATIVE_RESULT=success LINUX=true WINDOWS=true BROWSER=true PERF=true UI=true UI_BUILD=success EMBEDDED=success CHROME=success FIXTURE_DEPS=success NATIVE=success
run_case fail REGRESSION=true DRIVER_STANDARD=true RACE_REQUIRED=true PHASE05_REQUIRED=true DOCKER_REQUIRED=true NATIVE_REQUIRED=true LINUX=true WINDOWS=true UI_BUILD=success EMBEDDED=success
echo 'PASS: 39 UI/browser/fixture outcome cases'
