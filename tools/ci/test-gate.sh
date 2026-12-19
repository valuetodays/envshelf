#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
run_case() {
  local expected="$1"
  shift
  if env PLAN_RESULT=success VERIFY_RESULT=success CONSUMERS_REQUIRED=false CONSUMERS_RESULT=skipped IMPORT_REQUIRED=false IMPORT_RESULT=skipped SCOPE_REASON=test "$@" bash "$root/check-gate.sh" >/dev/null 2>&1; then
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
echo 'PASS: 8 CI Gate cases'
