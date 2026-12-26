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
test "$(bash "$root/run-browser-fixture.sh" false false false)" = 'run test:envshelf:cases -- u02-export'
test "$(bash "$root/run-browser-fixture.sh" false false true)" = 'run test:envshelf:cases -- standard u02-export'
test "$(bash "$root/run-browser-fixture.sh" false true true)" = 'run test:envshelf:cases -- standard large-fixture large-schedule u02-export'
test "$(bash "$root/run-browser-fixture.sh" true true true)" = 'run test:envshelf'
for invalid in 'true false true' 'false true false' 'bogus false false' 'false false' 'false false false extra' ''; do
  # Deliberate splitting of fixed test vectors.
  if bash "$root/run-browser-fixture.sh" $invalid; then
    exit 1
  fi
done
echo 'PASS: 10 browser fixture dispatch cases'
