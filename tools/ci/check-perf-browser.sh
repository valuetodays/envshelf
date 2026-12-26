#!/usr/bin/env bash
set -euo pipefail
for flag in "$PERF" "$BROWSER" "$LINUX" "$WINDOWS" "$UI" "$MEASUREMENTS"; do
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
build=skipped
go_checks=skipped
chrome=skipped
if [[ "$RUNNER_OS" = Linux && "$LINUX" = true || "$RUNNER_OS" = Windows && "$WINDOWS" = true ]]; then
  go_checks=success
fi
if [[ "$UI" = true || "$go_checks" = success ]]; then
  build=success
fi
# A browser flow cannot pass without the real embedded service on this OS.
if [[ "$UI" = true || "$BROWSER" = true ]]; then
  test "$build" = success
  chrome=success
fi
if [[ "$PERF" = true || "$BROWSER" = true ]]; then
  checks=success
  if [[ "$build" = success ]]; then
    native=success
  fi
fi
if [[ "$RUNNER_OS" = Linux && "$PERF" = true && "$LINUX" = false && "$WINDOWS" = false && "$UI" = false ]]; then
  published=success
fi
test "$CHECKS" = "$checks"
test "$NATIVE" = "$native"
test "$PUBLISHED" = "$published"
test "$UI_BUILD" = "$build"
test "$EMBEDDED" = "$build"
test "$CHROME" = "$chrome"
test "$GO_CHECKS" = "$go_checks"

experiments=skipped
if [[ "$RUNNER_OS" = Linux && "$LINUX" = true && "$MEASUREMENTS" = true ]]; then
  experiments=success
fi
for outcome in "$ACTIVITY_EXPERIMENT" "$TRANSACTION_EXPERIMENT" "$CPU_EXPERIMENT" "$BULK_EXPERIMENT"; do
  test "$outcome" = "$experiments"
done
