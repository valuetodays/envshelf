#!/usr/bin/env bash
# Resolve the Docker Hub target without logging credentials.
set -euo pipefail
export LC_ALL=C

username=${DOCKER_HUB_USERNAME-}
if [[ -z "$username" ]]; then
  printf 'DOCKER_HUB_USERNAME is missing or empty.\n' >&2
  exit 1
fi
if [[ ! "$username" =~ ^[a-z0-9]+([_-][a-z0-9]+)*$ ]]; then
  printf 'DOCKER_HUB_USERNAME is not a valid lowercase registry namespace; check whitespace and quotes.\n' >&2
  exit 1
fi
if [[ -z "${DOCKER_HUB_TOKEN-}" ]]; then
  printf 'DOCKER_HUB_TOKEN is missing or empty.\n' >&2
  exit 1
fi
if [[ "$DOCKER_HUB_TOKEN" =~ [[:space:]] ]]; then
  printf 'DOCKER_HUB_TOKEN contains whitespace; check the pasted value.\n' >&2
  exit 1
fi
printf '%s/envshelf\n' "$username"
