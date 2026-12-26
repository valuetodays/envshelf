#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
run_case() {
  local expected="$1"
  shift
  if env RUNNER_OS=Linux LINUX=false WINDOWS=false REGRESSION=false MEASUREMENTS=false RACE_REQUIRED=false RACE_RESULT=skipped GO_BUILD=skipped GO_CHECKS=skipped ACTIVITY_EXPERIMENT=skipped TRANSACTION_EXPERIMENT=skipped CPU_EXPERIMENT=skipped BULK_EXPERIMENT=skipped "$@" bash "$root/check-go-job.sh"; then
    test "$expected" = pass
  else
    test "$expected" = fail
  fi
}
run_case pass
run_case pass LINUX=true GO_BUILD=success GO_CHECKS=success
run_case pass RUNNER_OS=Windows WINDOWS=true GO_BUILD=success GO_CHECKS=success
run_case pass RUNNER_OS=Windows LINUX=true
run_case fail LINUX=true GO_CHECKS=success
run_case fail LINUX=true GO_BUILD=success
run_case fail GO_CHECKS=success
run_case fail GO_BUILD=success
run_case fail WINDOWS=
run_case fail RACE_REQUIRED=true
run_case fail MEASUREMENTS=true
run_case fail REGRESSION=true
run_case pass LINUX=true WINDOWS=true REGRESSION=true RACE_REQUIRED=true RACE_RESULT=success GO_BUILD=success GO_CHECKS=success
run_case fail LINUX=true WINDOWS=true REGRESSION=true RACE_REQUIRED=true GO_BUILD=success GO_CHECKS=success
run_case pass RUNNER_OS=Windows LINUX=true WINDOWS=true REGRESSION=true MEASUREMENTS=true RACE_REQUIRED=true GO_BUILD=success GO_CHECKS=success
run_case pass LINUX=true WINDOWS=true REGRESSION=true MEASUREMENTS=true RACE_REQUIRED=true RACE_RESULT=success GO_BUILD=success GO_CHECKS=success ACTIVITY_EXPERIMENT=success TRANSACTION_EXPERIMENT=success CPU_EXPERIMENT=success BULK_EXPERIMENT=success
run_case fail LINUX=true WINDOWS=true REGRESSION=true MEASUREMENTS=true RACE_REQUIRED=true RACE_RESULT=success GO_BUILD=success GO_CHECKS=success ACTIVITY_EXPERIMENT=success TRANSACTION_EXPERIMENT=success CPU_EXPERIMENT=success
run_case fail ACTIVITY_EXPERIMENT=success
echo 'PASS: 18 Go matrix outcome cases'
