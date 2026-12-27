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
set -euo pipefail
if [[ "$MODE" == api_error ]]; then
  exit 1
fi
if [[ "$*" == *workflows/ci.yml/runs* ]]; then
  test "$*" = "api --method GET repos/example/envshelf/actions/workflows/ci.yml/runs -f head_sha=$SHA_FIXTURE -f event=$([[ "$CHANNEL" == trial ]] && echo push || echo workflow_dispatch) -f branch=main -f per_page=10"
  sha="$SHA_FIXTURE"
  branch=main
  event=workflow_dispatch
  title="Foundation / regression"
  if [[ "$CHANNEL" == trial ]]; then
    event=push
    title="Foundation / auto"
  fi
  status=completed
  conclusion=success
  case "$MODE" in
    empty) echo '{"workflow_runs":[]}'; exit 0 ;;
    wrong_sha) sha=2222222222222222222222222222222222222222 ;;
    wrong_branch) branch=topic ;;
    wrong_event) event=pull_request ;;
    running) status=in_progress; conclusion=null ;;
    failed) conclusion=failure ;;
    auto) title="Foundation / auto" ;;
    quick) title="Foundation / quick" ;;
    full) title="Foundation / full" ;;
  esac
  run=$(jq -nc --arg sha "$sha" --arg branch "$branch" --arg event "$event" --arg title "$title" --arg status "$status" --arg conclusion "$conclusion" '{head_sha:$sha,head_branch:$branch,event:$event,display_title:$title,status:$status,conclusion:$conclusion,id:1}')
  if [[ "$MODE" == newer_failed ]]; then
    jq -nc --argjson run "$run" '{workflow_runs:[($run | .id=2 | .conclusion="failure"),$run]}'
  else
    jq -nc --argjson run "$run" '{workflow_runs:[$run]}'
  fi
else
  test "$*" = "api --method GET repos/example/envshelf/actions/runs/1/jobs -f per_page=100"
  if [[ "$CHANNEL" == trial ]]; then
    names='["CI Gate"]'
  else
    names='["plan","verify (ubuntu-24.04)","verify (windows-2025)","go-check (ubuntu-24.04)","go-check (windows-2025)","driver-check (ubuntu-24.04)","driver-check (windows-2025)","consumers","import","CI Gate"]'
  fi
  jobs=$(jq -nc --argjson names "$names" '{jobs:[$names[] | {name:.,status:"completed",conclusion:"success"}]}')
  case "$MODE" in
    missing_gate) jq '.jobs |= map(select(.name != "CI Gate"))' <<< "$jobs" ;;
    failed_gate) jq '(.jobs[] | select(.name == "CI Gate") | .conclusion) = "failure"' <<< "$jobs" ;;
    missing_consumer) jq '.jobs |= map(select(.name != "consumers"))' <<< "$jobs" ;;
    skipped_import) jq '(.jobs[] | select(.name == "import") | .conclusion) = "skipped"' <<< "$jobs" ;;
    duplicate_gate) jq '.jobs += [.jobs[-1]]' <<< "$jobs" ;;
    running_job) jq '(.jobs[] | select(.name == "go-check (ubuntu-24.04)") | .status) = "in_progress"' <<< "$jobs" ;;
    *) printf '%s\n' "$jobs" ;;
  esac
fi
MOCK
chmod +x "$tmp/git" "$tmp/gh"
export PATH="$tmp:$PATH"
count=0
run_case() {
  local channel="$1" mode="$2" expected="$3"
  : > "$GITHUB_OUTPUT"
  CHANNEL="$channel" MODE="$mode" bash "$root/release-profile.sh"
  test "$(cat "$GITHUB_OUTPUT")" = "profile=$expected"
  count=$((count+1))
}
run_case trial valid trial
for mode in empty wrong_sha wrong_branch wrong_event running failed missing_gate failed_gate api_error; do
  run_case trial "$mode" regression
done
run_case latest valid release-verified
run_case latest full release-verified
for mode in empty wrong_sha wrong_branch wrong_event running failed auto quick newer_failed missing_gate failed_gate missing_consumer skipped_import duplicate_gate running_job api_error; do
  run_case latest "$mode" regression
done
: > "$GITHUB_OUTPUT"
if CHANNEL=invalid MODE=valid bash "$root/release-profile.sh"; then
  echo 'Unexpected invalid channel acceptance' >&2
  exit 1
fi
test ! -s "$GITHUB_OUTPUT"
count=$((count+1))
echo "PASS: $count exact-commit release profile cases"
