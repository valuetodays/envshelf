#!/usr/bin/env bash
# Print only the rolling Docker tag for a valid Git release tag.
set -euo pipefail
export LC_ALL=C

tag=${1-}
if [[ "$tag" =~ ^v-trial-([0-9]{8})-(0[1-9]|[1-9][0-9])$ ]]; then
  day=${BASH_REMATCH[1]}
  if [[ "$(date -u -d "${day:0:4}-${day:4:2}-${day:6:2}" +%Y%m%d 2>/dev/null)" == "$day" && "${day:0:4}" != "0000" ]]; then
    printf '%s\n' trial
    exit 0
  fi
elif [[ "$tag" =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; then
  # Docker tags have a 128-character limit; reserve 20 for the UTC suffix.
  if [[ ${#tag} -le 108 ]]; then
    printf '%s\n' latest
    exit 0
  fi
fi
printf '%s\n' 'Invalid EnvShelf publication tag.' >&2
exit 1
