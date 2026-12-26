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
required_union() {
  for flag in "$1" "$2"; do
    case "$flag" in
      true|false) ;;
      *) echo 'Missing plan flag' >&2; exit 1 ;;
    esac
  done
  if [[ "$1" = true || "$2" = true ]]; then
    check true "$3"
  else
    check false "$3"
  fi
}
required_union "$LINUX_REQUIRED" "$WINDOWS_REQUIRED" "$GO_RESULT"
required_union "$BROWSER_REQUIRED" "$PERF_REQUIRED" "$DRIVER_RESULT"
check "$CONSUMERS_REQUIRED" "$CONSUMERS_RESULT"
check "$IMPORT_REQUIRED" "$IMPORT_RESULT"
echo "CI Gate passed: $SCOPE_REASON"
