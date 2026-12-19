#!/usr/bin/env bash
set -euo pipefail
script="$(dirname "$0")/tag-policy.sh"
check() {
  local tag=$1 expected=$2
  if [[ "$(bash "$script" "$tag")" != "$expected" ]]; then
    printf 'Incorrect channel for %s\n' "$tag" >&2
    exit 1
  fi
}
reject() {
  local tag=$1
  if bash "$script" "$tag" >/dev/null 2>&1; then
    printf 'Accepted invalid tag: %s\n' "$tag" >&2
    exit 1
  fi
}
check v-trial-20261219-01 trial
check v-trial-20240229-99 trial
check v0.0.1 latest
check v12.34.56 latest
check v0.0.0 latest
for tag in v-trial-20260229-01 v-trial-20261301-01 v-trial-20261219-00 v-trial-20261219-100 v-trial-00001219-01 v-0.0.1 v0.01 v01.0.1 v0.0.1-rc1 v0.0.1+meta trial latest v-trial-20261219-1 ''; do
  reject "$tag"
done
printf -v long '%0110d' 0
reject "v1.${long//0/1}.0"
printf 'Release tag policy tests passed.\n'
