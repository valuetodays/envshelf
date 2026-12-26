#!/usr/bin/env bash
set -euo pipefail
for flag in "$LINUX" "$WINDOWS" "$REGRESSION" "$MEASUREMENTS" "$RACE_REQUIRED"; do
  case "$flag" in
    true|false) ;;
    *) echo 'Missing Go scope' >&2; exit 1 ;;
  esac
done
case "$RUNNER_OS" in
  Linux|Windows) ;;
  *) exit 1 ;;
esac
if [[ "$REGRESSION" = true ]]; then
  test "$LINUX" = true
  test "$WINDOWS" = true
  test "$RACE_REQUIRED" = true
else
  test "$RACE_REQUIRED" = false
  test "$MEASUREMENTS" = false
fi
selected=skipped
race=skipped
experiments=skipped
if [[ "$RUNNER_OS" = Linux && "$LINUX" = true || "$RUNNER_OS" = Windows && "$WINDOWS" = true ]]; then
  selected=success
fi
if [[ "$RUNNER_OS" = Linux && "$selected" = success && "$RACE_REQUIRED" = true ]]; then
  race=success
fi
if [[ "$RUNNER_OS" = Linux && "$selected" = success && "$MEASUREMENTS" = true ]]; then
  experiments=success
fi
test "$GO_BUILD" = "$selected"
test "$GO_CHECKS" = "$selected"
test "$RACE_RESULT" = "$race"
for outcome in "$ACTIVITY_EXPERIMENT" "$TRANSACTION_EXPERIMENT" "$CPU_EXPERIMENT" "$BULK_EXPERIMENT"; do
  test "$outcome" = "$experiments"
done
