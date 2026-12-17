#!/usr/bin/env bash
# Native Phase 05 integration evidence; only disposable synthetic instances.
set -Eeuo pipefail
cd "$(dirname "$0")/../.."
start=$(date +%s)
stamp=$(date -u +%Y%m%dT%H%M%SZ)
sha=$(git rev-parse HEAD)
report="local-reports/exp05-$stamp-${sha:0:8}"
mkdir -p "$report"
finish() {
  rc=$?
  trap - EXIT
  set +e
  if [ "$rc" -eq 0 ]; then status=SUCCESS; else status=FAILURE; fi
  printf '[%s] %s elapsed=%ss commit=%s\n' "$status" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(( $(date +%s) - start ))" "$sha" | tee -a "$report/result.txt"
  (cd "$report" && sha256sum result.txt commands.log > SHA256SUMS) || rc=1
  tar -czf "$report.tar.gz" -C "$(dirname "$report")" "$(basename "$report")" || rc=1
  sha256sum "$report.tar.gz" || rc=1
  exit "$rc"
}
trap finish EXIT
printf '[START] %s commit=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$sha" | tee "$report/result.txt"
{
  uname -srm
  go version
  node --version
  if [ "${1:-}" != "--built" ]; then
    (cd frontend && npm ci && npm run typecheck && npm run build)
    mkdir -p bin
    go build -mod=readonly -trimpath -o "bin/envshelf$(go env GOEXE)" ./backend/cmd/envshelf
  fi
  go test -count=1 ./backend/internal/operations ./backend/internal/httpapi ./backend/internal/storage ./backend/internal/audit -run 'Test(Backup|Restore|Activity|SafeMetadata)'
  node tools/exp-05/probe.mjs
} 2>&1 | tee "$report/commands.log"
