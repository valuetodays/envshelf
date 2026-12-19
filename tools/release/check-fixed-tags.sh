#!/usr/bin/env bash
# Fail closed if the public registry cannot prove both fixed tags absent.
# This is a preflight, not an atomic lock. Enable Docker Hub immutable tags.
set -euo pipefail
repository=${1:?Registry repository required}
tag=${2:?Git tag required}
dated=${3:?Timestamp tag required}
if [[ ! "$repository" =~ ^[a-z0-9]+([_-][a-z0-9]+)*/envshelf$ ]]; then
  printf 'Invalid EnvShelf registry repository.\n' >&2
  exit 1
fi
bash "$(dirname "$0")/tag-policy.sh" "$tag" >/dev/null
if [[ "$dated" != "$tag"-* ]]; then
  printf 'Invalid timestamp tag.\n' >&2
  exit 1
fi
token=$(curl --fail --silent --show-error --retry 2 --max-time 20 --get \
  --data-urlencode 'service=registry.docker.io' \
  --data-urlencode "scope=repository:$repository:pull" \
  https://auth.docker.io/token | jq -er '.token | select(type == "string" and length > 0)')
for fixed in "$tag" "$dated"; do
  status=$(curl --silent --show-error --retry 2 --max-time 20 --head --output /dev/null --write-out '%{http_code}' \
    -H "Authorization: Bearer $token" \
    -H 'Accept: application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.docker.distribution.manifest.v2+json' \
    "https://registry-1.docker.io/v2/$repository/manifests/$fixed")
  case "$status" in
    404) ;;
    200)
      printf 'Fixed registry tag already exists: %s\n' "$fixed" >&2
      exit 1
      ;;
    *)
      printf 'Registry preflight failed (HTTP %s); no push.\n' "$status" >&2
      exit 1
      ;;
  esac
done
