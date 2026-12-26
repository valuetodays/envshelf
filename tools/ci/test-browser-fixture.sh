#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/npm" <<'MOCK'
#!/usr/bin/env bash
printf '%s\n' "$*"
MOCK
chmod +x "$tmp/npm"
export PATH="$tmp:$PATH"
test "$(bash "$root/run-browser-fixture.sh" false)" = 'run test:envshelf:cases -- standard large-fixture large-schedule u02-export'
test "$(bash "$root/run-browser-fixture.sh" true)" = 'run test:envshelf'
if bash "$root/run-browser-fixture.sh" bogus; then
  exit 1
fi
if bash "$root/run-browser-fixture.sh"; then
  exit 1
fi
echo 'PASS: 4 browser fixture dispatch cases'
