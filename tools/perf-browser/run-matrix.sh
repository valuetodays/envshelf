#!/usr/bin/env bash
# Sequential, bounded deployment workload matrix. No image build.
set -euo pipefail
export LC_ALL=C
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

batch_id="${PERF_MATRIX_ID:-matrix-$(date -u +%Y%m%dT%H%M%SZ)-$$}"
if [[ ! "$batch_id" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,75}$ ]]; then
    echo 'Invalid PERF_MATRIX_ID.' >&2
    exit 2
fi
plans=(matrix-1.example.json concurrent.example.json matrix-5.example.json matrix-10.example.json)
workers=(1 2 5 10)
session_mode="${PERF_MATRIX_SESSION_MODE:-lifecycle}"
case "$session_mode" in
    lifecycle) ;;
    persistent) plans=(matrix-session-1.example.json matrix-session-2.example.json matrix-session-5.example.json matrix-session-10.example.json) ;;
    *) echo 'Invalid PERF_MATRIX_SESSION_MODE.' >&2; exit 2 ;;
esac
for plan in "${plans[@]}"; do
    if [[ ! -f "$plan" ]]; then
        echo 'Missing matrix plan.' >&2
        exit 2
    fi
done
if ! docker image inspect envshelf-perf:local >/dev/null 2>&1; then
    echo 'Build envshelf-perf:local first; this wrapper does not build images.' >&2
    exit 2
fi
reports="$(cd ../.. && pwd)/local-reports/perf-browser"
mkdir -p -- "$reports"
lock="$reports/.matrix-lock"
if ! mkdir -- "$lock"; then
    echo 'Another matrix is active or needs manual lock reconciliation.' >&2
    exit 2
fi
trap 'rmdir -- "$lock"' EXIT
batch_dir="$reports/$batch_id"
# Preflight all IDs; run-docker.sh independently enforces non-overwrite.
for n in "${workers[@]}"; do
    run_dir="$reports/$batch_id-w$n"
    if [[ -e "$run_dir" || -L "$run_dir" || -e "$run_dir.execution.json" || -L "$run_dir.execution.json" ]]; then
        echo 'A matrix stage ID already exists; use a new PERF_MATRIX_ID.' >&2
        exit 2
    fi
done
if ! mkdir -- "$batch_dir"; then
    echo 'Matrix ID already exists; use a new PERF_MATRIX_ID.' >&2
    exit 2
fi
manifest="$batch_dir/matrix.jsonl"
utc_now() {
    date -u +%Y-%m-%dT%H:%M:%SZ
}
printf '{"event":"MATRIX_START","schemaVersion":1,"matrixId":"%s","startedAt":"%s","workers":[1,2,5,10],"sessionMode":"%s"}\n' \
    "$batch_id" "$(utc_now)" "$session_mode" > "$manifest"
echo "Matrix evidence: $manifest"
summarize() {
    if ! bash summarize-matrix.sh "$batch_id"; then
        echo 'Summary generation failed; raw evidence and matrix exit status retained.' >&2
    fi
}
completed=0
for i in "${!workers[@]}"; do
    n="${workers[$i]}"
    plan="${plans[$i]}"
    run_id="$batch_id-w$n"
    printf '{"event":"STAGE_START","workers":%d,"runId":"%s","plan":"%s","startedAt":"%s"}\n' \
        "$n" "$run_id" "$plan" "$(utc_now)" >> "$manifest"
    echo "Matrix stage: $n workers ($run_id)"
    # Override any previous single-run environment values. The existing
    # runner provides the complete duration, evidence and actual exit status.
    if PERF_PLAN_FILE="$plan" PERF_RUN_ID="$run_id" bash run-docker.sh; then
        status=0
    else
        status=$?
    fi
    printf '{"event":"STAGE_END","workers":%d,"runId":"%s","endedAt":"%s","exitCode":%d}\n' \
        "$n" "$run_id" "$(utc_now)" "$status" >> "$manifest"
    if [[ "$status" -ne 0 ]]; then
        printf '{"event":"MATRIX_END","endedAt":"%s","completedStages":%d,"status":"STOPPED","exitCode":%d}\n' \
            "$(utc_now)" "$completed" "$status" >> "$manifest"
        summarize
        echo 'Matrix stopped at failed stage; inspect its evidence before running again.' >&2
        exit "$status"
    fi
    completed=$((completed + 1))
done
printf '{"event":"MATRIX_END","endedAt":"%s","completedStages":%d,"status":"COMPLETE","exitCode":0}\n' \
    "$(utc_now)" "$completed" >> "$manifest"
summarize
echo "Matrix completed: $batch_id"
