#!/usr/bin/env bash
# Run from the host; use the existing driver image and mount current source.
set -euo pipefail
export LC_ALL=C
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

export PERF_PLAN_FILE="${PERF_PLAN_FILE:-concurrent.example.json}"
export PERF_UID="${PERF_UID:-$(id -u)}"
export PERF_GID="${PERF_GID:-$(id -g)}"
export PERF_RUN_ID="${PERF_RUN_ID:-run-$(date -u +%Y%m%dT%H%M%SZ)-$$}"

if [[ ! "$PERF_RUN_ID" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$ ]]; then
    echo 'Invalid PERF_RUN_ID.' >&2
    exit 2
fi
if ! docker image inspect envshelf-perf:local >/dev/null 2>&1; then
    echo 'Build envshelf-perf:local first; this wrapper does not build images.' >&2
    exit 2
fi

reports="$(cd ../.. && pwd)/local-reports/perf-browser"
mkdir -p -- "$reports"
run_dir="$reports/$PERF_RUN_ID"
fallback="$reports/$PERF_RUN_ID.execution.json"
lock="$reports/.$PERF_RUN_ID.execution-lock"
if ! mkdir -- "$lock"; then
    echo 'Run ID is already in use.' >&2
    exit 2
fi
timing_file="$lock/elapsed"
cleanup() {
    rm -f -- "$timing_file"
    rmdir -- "$lock"
}
trap cleanup EXIT
if [[ -e "$run_dir" || -L "$run_dir" || -e "$fallback" || -L "$fallback" ]]; then
    echo 'Run ID already exists; use a new PERF_RUN_ID.' >&2
    exit 2
fi

# Preserve Docker stderr and exit status while capturing Bash's elapsed time.
TIMEFORMAT='%3R'
started_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)
echo "Started (UTC): $started_at"
exec 3>&2
if { time docker compose run --rm -v "$PWD/src:/opt/envshelf-perf/src:ro" envshelf-perf 2>&3; } 2>"$timing_file"; then
    exit_code=0
else
    exit_code=$?
fi
exec 3>&-
ended_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)
elapsed=$(cat -- "$timing_file")
if [[ ! "$elapsed" =~ ^[0-9]+([.][0-9]+)?$ ]]; then
    elapsed=null
fi

# The driver exclusively creates its own run directory. A startup failure may
# occur before it exists; retain a sibling record without creating that directory.
if [[ -d "$run_dir" && ! -L "$run_dir" ]]; then
    output="$run_dir/execution.json"
    report_dir="$run_dir"
else
    output="$fallback"
    report_dir="$reports"
fi
if ! (set -o noclobber; printf '{\n  "schemaVersion": 1,\n  "runId": "%s",\n  "startedAt": "%s",\n  "endedAt": "%s",\n  "elapsedSeconds": %s,\n  "exitCode": %d\n}\n' \
    "$PERF_RUN_ID" "$started_at" "$ended_at" "$elapsed" "$exit_code" > "$output"); then
    echo 'Could not write execution evidence.' >&2
    if [[ "$exit_code" -eq 0 ]]; then
        exit 1
    fi
    exit "$exit_code"
fi
echo "Ended (UTC): $ended_at"
echo "Elapsed seconds: $elapsed; exit code: $exit_code"
echo "Execution record: $output"
if [[ "$report_dir" != "$run_dir" ]]; then
    echo "Run directory was not created; showing the parent report directory."
fi
echo "Report directory: $report_dir"
exit "$exit_code"
