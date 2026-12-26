#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
run_case() {
  local expected="$1"
  shift
  if env PLAN_RESULT=success VERIFY_RESULT=success LINUX_REQUIRED=false WINDOWS_REQUIRED=false BROWSER_REQUIRED=false PERF_REQUIRED=false GO_RESULT=skipped DRIVER_RESULT=skipped CONSUMERS_REQUIRED=false CONSUMERS_RESULT=skipped IMPORT_REQUIRED=false IMPORT_RESULT=skipped SCOPE_REASON=test "$@" bash "$root/check-gate.sh" >/dev/null 2>&1; then
    test "$expected" = pass
  else
    test "$expected" = fail
  fi
}
run_case pass
run_case pass CONSUMERS_REQUIRED=true CONSUMERS_RESULT=success IMPORT_REQUIRED=true IMPORT_RESULT=success
run_case fail PLAN_RESULT=failure
run_case fail VERIFY_RESULT=cancelled
run_case fail CONSUMERS_REQUIRED=true CONSUMERS_RESULT=skipped
run_case fail IMPORT_REQUIRED=true IMPORT_RESULT=failure
run_case fail CONSUMERS_REQUIRED=false CONSUMERS_RESULT=success
run_case fail IMPORT_REQUIRED= IMPORT_RESULT=skipped
run_case pass LINUX_REQUIRED=true GO_RESULT=success
run_case pass WINDOWS_REQUIRED=true GO_RESULT=success
run_case pass PERF_REQUIRED=true DRIVER_RESULT=success
run_case pass BROWSER_REQUIRED=true DRIVER_RESULT=success
run_case fail LINUX_REQUIRED=true GO_RESULT=skipped
run_case fail WINDOWS_REQUIRED=true GO_RESULT=failure
run_case fail BROWSER_REQUIRED=true DRIVER_RESULT=cancelled
run_case fail PERF_REQUIRED=true DRIVER_RESULT=skipped
run_case fail GO_RESULT=success
run_case fail DRIVER_RESULT=success
run_case fail LINUX_REQUIRED=
run_case fail PERF_REQUIRED=
echo 'PASS: 20 CI Gate cases'
