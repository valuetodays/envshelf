#!/usr/bin/env bash
set -euo pipefail
test "$PLAN_RESULT" = success
test "$VERIFY_RESULT" = success
check() {
  case "$1:$2" in
    true:success|false:skipped) ;;
    *) echo "Unexpected check result: $1:$2" >&2; exit 1 ;;
  esac
}
check "$CONSUMERS_REQUIRED" "$CONSUMERS_RESULT"
check "$IMPORT_REQUIRED" "$IMPORT_RESULT"
echo "CI Gate passed: $SCOPE_REASON"
