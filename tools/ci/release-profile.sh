#!/usr/bin/env bash
set -euo pipefail
# Never schedule long performance experiments by publishing a tag.
profile=regression
sha="$(git rev-parse HEAD)"
case "$CHANNEL" in
  trial)
    # The previously established trial path may reuse a scoped main CI Gate.
    if runs="$(gh api --method GET "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs" -f head_sha="$sha" -f event=push -f branch=main -f per_page=10)" &&
       run_id="$(jq -er --arg sha "$sha" '.workflow_runs[0] | select(.head_sha == $sha and .head_branch == "main" and .event == "push" and .status == "completed" and .conclusion == "success") | .id' <<< "$runs")" &&
       jobs="$(gh api --method GET "repos/$GITHUB_REPOSITORY/actions/runs/$run_id/jobs" -f per_page=100)" &&
       jq -e 'any(.jobs[]; .name == "CI Gate" and .status == "completed" and .conclusion == "success")' <<< "$jobs" >/dev/null; then
      profile=trial
      echo "Reusing scoped main CI Gate: run $run_id."
    fi
    ;;
  latest)
    # Only the same revision, main, explicit regression/full dispatch and all
    # successful correctness jobs qualify. Never trust routine PR/main CI.
    if runs="$(gh api --method GET "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs" -f head_sha="$sha" -f event=workflow_dispatch -f branch=main -f per_page=10)" &&
       run_id="$(jq -er --arg sha "$sha" '[
         .workflow_runs[] | select(.display_title == "Foundation / regression" or .display_title == "Foundation / full")
       ][0] | select(.head_sha == $sha and .head_branch == "main" and .event == "workflow_dispatch" and .status == "completed" and .conclusion == "success") | .id' <<< "$runs")" &&
       jobs="$(gh api --method GET "repos/$GITHUB_REPOSITORY/actions/runs/$run_id/jobs" -f per_page=100)" &&
       jq -e '["plan", "verify (ubuntu-24.04)", "verify (windows-2025)", "go-check (ubuntu-24.04)", "go-check (windows-2025)", "driver-check (ubuntu-24.04)", "driver-check (windows-2025)", "consumers", "import", "CI Gate"] as $required
         | .jobs as $jobs
         | all($required[]; . as $name | ([$jobs[] | select(.name == $name)] | length) == 1
           and ([$jobs[] | select(.name == $name and .status == "completed" and .conclusion == "success")] | length) == 1)' <<< "$jobs" >/dev/null; then
      profile=release-verified
      echo "Reusing exact main extended correctness: run $run_id."
    fi
    ;;
  *)
    echo "Invalid publication channel." >&2
    exit 1
    ;;
esac
if [[ "$profile" == regression ]]; then
  echo "No qualifying exact-revision evidence; running extended correctness (no long experiments)." >&2
fi
printf 'profile=%s\n' "$profile" >> "$GITHUB_OUTPUT"
