#!/usr/bin/env bash
set -euo pipefail
for flag in "$PERF" "$BROWSER" "$LINUX" "$WINDOWS"; do
  case "$flag" in
    true|false) ;;
    *) echo 'Missing browser driver scope' >&2; exit 1 ;;
  esac
done
checks=skipped
native=skipped
published=skipped
case "$RUNNER_OS" in
  Linux|Windows) ;;
  *) exit 1 ;;
esac
if [[ "$PERF" = true || "$BROWSER" = true ]]; then
  checks=success
  if [[ "$RUNNER_OS" = Linux && "$LINUX" = true || "$RUNNER_OS" = Windows && "$WINDOWS" = true ]]; then
    native=success
  fi
fi
if [[ "$RUNNER_OS" = Linux && "$PERF" = true && "$LINUX" = false && "$WINDOWS" = false ]]; then
  published=success
fi
test "$CHECKS" = "$checks"
test "$NATIVE" = "$native"
test "$PUBLISHED" = "$published"
