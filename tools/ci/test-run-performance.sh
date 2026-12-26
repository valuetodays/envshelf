#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/repo/tools/ci" "$tmp/repo/frontend" "$tmp/repo/tools/perf-browser" "$tmp/mock"
cp "$root/run-performance.sh" "$tmp/repo/tools/ci/"
printf 'local-reports/\n' > "$tmp/repo/.gitignore"
cat > "$tmp/mock/npm" <<'MOCK'
#!/usr/bin/env bash
if [[ "$1" = --version ]]; then
  echo 11.21.3
else
  echo "npm $*" >> "$TRACE"
fi
MOCK
cat > "$tmp/mock/go" <<'MOCK'
#!/usr/bin/env bash
echo "go $*" >> "$TRACE"
exit "${MOCK_GO_EXIT:-0}"
MOCK
chmod +x "$tmp/mock/"*
export PATH="$tmp/mock:$PATH" TRACE="$tmp/trace"
cd "$tmp/repo"
git init -q
git -c user.name=Test -c user.email=test@example.invalid add .
git -c user.name=Test -c user.email=test@example.invalid commit -qm fixture
if bash tools/ci/run-performance.sh bogus; then
  exit 1
fi
if MOCK_GO_EXIT=7 bash tools/ci/run-performance.sh go-diagnostics; then
  exit 1
else
  test "$?" = 7
fi
test "$(grep -c '^go ' "$TRACE")" = 1
grep -q 'exit_status=7' local-reports/performance-go-diagnostics-*/run.log
: > "$TRACE"
bash tools/ci/run-performance.sh go-diagnostics
test "$(grep -c '^go ' "$TRACE")" = 4
grep -q 'exit_status=0' local-reports/performance-go-diagnostics-*/run.log
echo dirty > dirty
if bash tools/ci/run-performance.sh go-diagnostics; then
  exit 1
fi
echo 'PASS: 4 explicit performance command checks'
