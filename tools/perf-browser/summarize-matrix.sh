#!/usr/bin/env bash
# Offline, credential-free summary using the already installed driver image.
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
if [[ "$#" -ne 1 || ! "$1" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,75}$ ]]; then
    echo 'Usage: bash summarize-matrix.sh MATRIX_ID' >&2
    exit 2
fi
id="$1"
reports="$(cd ../.. && pwd)/local-reports/perf-browser"
batch="$reports/$id"
if [[ ! -d "$batch" || -L "$batch" || -e "$batch/summary.json" || -L "$batch/summary.json" || -e "$batch/summary.md" || -L "$batch/summary.md" ]]; then
    echo 'Missing batch or summary already exists.' >&2
    exit 2
fi
if ! docker image inspect envshelf-perf:local >/dev/null 2>&1; then
    echo 'Existing driver image required; no build.' >&2
    exit 2
fi
# Never load .env.perf, use the network, or mount the reports read-write.
docker run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
    --user "$(id -u):$(id -g)" --entrypoint node \
    -v "$PWD/src:/opt/envshelf-perf/src:ro" -v "$reports:/reports:ro" \
    -v "$batch:/output/$id:rw" envshelf-perf:local \
    /opt/envshelf-perf/src/matrix-summary.mjs /reports "$id" "/output/$id"
echo "Matrix summary: $batch/summary.md"
