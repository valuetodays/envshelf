#!/usr/bin/env bash
set -euo pipefail
for flag in "$PERF" "$BROWSER" "$LINUX" "$WINDOWS" "$UI" "$MEASUREMENTS" "$REGRESSION" "$DRIVER_STANDARD" "$RACE_REQUIRED" "$PHASE05_REQUIRED" "$DOCKER_REQUIRED" "$NATIVE_REQUIRED"; do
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

if [[ "$MEASUREMENTS" = true ]]; then
  test "$REGRESSION" = true
fi
if [[ "$REGRESSION" = true ]]; then
  test "$DRIVER_STANDARD" = true
  test "$RACE_REQUIRED" = true
  test "$PHASE05_REQUIRED" = true
  test "$DOCKER_REQUIRED" = true
  test "$NATIVE_REQUIRED" = true
else
  test "$RACE_REQUIRED" = false
  test "$PHASE05_REQUIRED" = false
fi
expect_step() {
  local expected=skipped
  if [[ "$1" = true && "$2" = true ]]; then
    expected=success
  fi
  test "$3" = "$expected"
}
linux_runner=false
built=false
if [[ "$RUNNER_OS" = Linux ]]; then
  linux_runner=true
fi
if [[ "$build" = success ]]; then
  built=true
fi
expect_step "$RACE_REQUIRED" "$linux_runner" "$RACE_RESULT"
expect_step "$PHASE05_REQUIRED" "$built" "$PHASE05_RESULT"
expect_step "$NATIVE_REQUIRED" "$built" "$NATIVE_RESULT"
docker_runner=false
if [[ "$linux_runner" = true && "$built" = true ]]; then
  docker_runner=true
fi
expect_step "$DOCKER_REQUIRED" "$docker_runner" "$DOCKER_RESULT"
