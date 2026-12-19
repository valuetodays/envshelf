#!/usr/bin/env bash
set -euo pipefail
script="$(dirname "$0")/resolve-image.sh"
export DOCKER_HUB_USERNAME=exampleuser
export DOCKER_HUB_TOKEN=synthetic-token
test "$(bash "$script")" = exampleuser/envshelf
test "$(DOCKER_HUB_USERNAME=123456789 bash "$script")" = 123456789/envshelf
test "$(DOCKER_HUB_USERNAME=another-user bash "$script")" = another-user/envshelf
reject() {
  local expected=$1
  shift
  local output
  if output=$("$@" 2>&1); then
    printf 'Unexpected success for invalid credential configuration.\n' >&2
    exit 1
  fi
  if [[ "$output" != "$expected" ]]; then
    printf 'Unexpected diagnostic.\n' >&2
    exit 1
  fi
}
reject 'DOCKER_HUB_USERNAME is missing or empty.' env DOCKER_HUB_USERNAME= bash "$script"
for bad in ' exampleuser' 'exampleuser ' '"exampleuser"' 'user/name' 'ExampleUser'; do
  reject 'DOCKER_HUB_USERNAME is not a valid lowercase registry namespace; check whitespace and quotes.' env DOCKER_HUB_USERNAME="$bad" bash "$script"
done
reject 'DOCKER_HUB_TOKEN is missing or empty.' env DOCKER_HUB_TOKEN= bash "$script"
reject 'DOCKER_HUB_TOKEN contains whitespace; check the pasted value.' env DOCKER_HUB_TOKEN='synthetic token' bash "$script"
printf 'Registry credential configuration tests passed.\n'
