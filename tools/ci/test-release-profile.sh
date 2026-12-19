#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
export SHA_FIXTURE=1111111111111111111111111111111111111111
export GITHUB_REPOSITORY=example/envshelf
export GITHUB_OUTPUT="$tmp/output"
cat > "$tmp/git" <<'MOCK'
#!/usr/bin/env bash
test "$*" = "rev-parse HEAD"
printf '%s\n' "$SHA_FIXTURE"
MOCK
cat > "$tmp/gh" <<'MOCK'
#!/usr/bin/env bash
if [[ "$MODE" == api_error ]]; then
  exit 1
fi
if [[ "$*" == *workflows/ci.yml/runs* ]]; then
  sha="$SHA_FIXTURE"
  status=completed
  conclusion=success
  case "$MODE" in
    empty) echo '{"workflow_runs":[]}'; exit 0 ;;
    wrong_sha) sha=2222222222222222222222222222222222222222 ;;
    running) status=in_progress; conclusion=null ;;
    failed) conclusion=failure ;;
  esac
  printf '{"workflow_runs":[{"head_sha":"%s","status":"%s","conclusion":"%s","id":1}]}\n' "$sha" "$status" "$conclusion"
else
  case "$MODE" in
    missing_gate) echo '{"jobs":[]}' ;;
    failed_gate) echo '{"jobs":[{"name":"CI Gate","conclusion":"failure"}]}' ;;
    *) echo '{"jobs":[{"name":"CI Gate","conclusion":"success"}]}' ;;
  esac
fi
MOCK
chmod +x "$tmp/git" "$tmp/gh"
export PATH="$tmp:$PATH"
run_case() {
  local channel="$1" mode="$2" expected="$3"
  : > "$GITHUB_OUTPUT"
  CHANNEL="$channel" MODE="$mode" bash "$root/release-profile.sh"
  test "$(cat "$GITHUB_OUTPUT")" = "profile=$expected"
}
run_case trial valid trial
for mode in empty wrong_sha running failed missing_gate failed_gate api_error; do
  run_case trial "$mode" full
done
run_case latest valid full
echo 'PASS: 9 exact-commit release profile cases'
