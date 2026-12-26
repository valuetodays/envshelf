#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root"
selection="${1:-}"
case "$selection" in
  measured-cohort|large-measured-cohort|u01-measured-cohort|u01-serial-measured-cohort|u02-export|browser-all|go-diagnostics) ;;
  *) echo 'Usage: bash tools/ci/run-performance.sh {measured-cohort|large-measured-cohort|u01-measured-cohort|u01-serial-measured-cohort|u02-export|browser-all|go-diagnostics}' >&2; exit 2 ;;
esac
if [[ "$#" != 1 ]]; then
  exit 2
fi
if [[ "$selection" = go-diagnostics && "$(uname -s)" != Linux ]]; then
  echo 'Go diagnostic experiments require Linux.' >&2
  exit 2
fi
if [[ -n "$(git status --porcelain)" ]]; then
  echo 'Use a clean checkout of the exact revision to be assessed.' >&2
  exit 2
fi
if [[ -n "${ENVSHELF_PERF_FIXTURE_IMAGE:-}" ]]; then
  echo 'This command uses only a freshly built native disposable fixture.' >&2
  exit 2
fi
mkdir -p local-reports
report="$(mktemp -d "$root/local-reports/performance-${selection}-XXXXXX")"
start="$(date +%s)"
finish() {
  local status="$?"
  local end
  end="$(date +%s)"
  printf '[END] %s elapsed_seconds=%s exit_status=%s report=%s\n' "$(date -u +%FT%TZ)" "$((end-start))" "$status" "$report" | tee -a "$report/run.log"
  exit "$status"
}
trap finish EXIT
bash -euo pipefail -c '
  selection="$1"
  report="$2"
  printf "[START] %s revision=%s selection=%s report=%s\n" "$(date -u +%FT%TZ)" "$(git rev-parse HEAD)" "$selection" "$report"
  (
    cd frontend
    test "$(npm --version)" = 11.21.3
    npm ci
    npm run typecheck
    npm run build
  )
  if [[ "$selection" = go-diagnostics ]]; then
    ENVSHELF_RUN_ACTIVITY_EXPERIMENT=1 go test -count=1 -v -run "^TestActivityIndexExperiment$" ./backend/internal/audit
    ENVSHELF_RUN_TRANSACTION_DIAGNOSTICS=1 go test -count=1 -v -run "^TestTransactionDiagnostics$" ./backend/internal/httpapi
    ENVSHELF_RUN_CPU_ATTRIBUTION=1 go test -count=1 -v -timeout=12m -run "^TestFixedWorkCPUAttribution$" ./backend/internal/httpapi
    ENVSHELF_RUN_BULK_READ_EXPERIMENT=1 go test -count=1 -v -timeout=4m -run "^TestBulkReadExperiment$" ./backend/internal/core
  else
    go build -mod=readonly -trimpath -o "bin/envshelf$(go env GOEXE)" ./backend/cmd/envshelf
    cd tools/perf-browser
    npm ci
    if [[ "$selection" = browser-all ]]; then
      npm run test:envshelf
    else
      npm run test:envshelf:cases -- "$selection"
    fi
  fi
' -- "$selection" "$report" 2>&1 | tee "$report/run.log"
