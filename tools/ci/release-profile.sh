#!/usr/bin/env bash
set -euo pipefail
profile=full
if [[ "$CHANNEL" == trial ]]; then
  # A scoped main CI must have passed at this exact commit; otherwise
  # use full CI rather than trusting an unverified prior run.
  sha="$(git rev-parse HEAD)"
  if runs="$(gh api --method GET "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs" -f head_sha="$sha" -f event=push -f branch=main -f per_page=10)" &&
     run_id="$(jq -er --arg sha "$sha" '.workflow_runs[0] | select(.head_sha == $sha and .status == "completed" and .conclusion == "success") | .id' <<< "$runs")" &&
     jobs="$(gh api --method GET "repos/$GITHUB_REPOSITORY/actions/runs/$run_id/jobs" -f per_page=100)" &&
     jq -e 'any(.jobs[]; .name == "CI Gate" and .conclusion == "success")' <<< "$jobs" >/dev/null; then
    profile=trial
  else
    echo "No successful scoped main gate at this exact commit; using full CI."
  fi
fi
printf 'profile=%s\n' "$profile" >> "$GITHUB_OUTPUT"
