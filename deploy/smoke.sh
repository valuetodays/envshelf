#!/usr/bin/env bash
# Run from the repository root with an unused loopback port 8080.
set -euo pipefail
scratch=$(mktemp -d)
export ENVSHELF_MASTER_KEY_FILE="$scratch/key"
openssl rand -base64 32 > "$ENVSHELF_MASTER_KEY_FILE"
# The temporary parent is private. Allow the container UID to read the mount.
chmod 0444 "$ENVSHELF_MASTER_KEY_FILE"
compose=(docker compose -p "envshelf-smoke-$(basename "$scratch" | tr '[:upper:].' '[:lower:]-')" -f deploy/compose.yaml)
cleanup() {
  "${compose[@]}" down -v
  rm -f "$ENVSHELF_MASTER_KEY_FILE"
  rmdir "$scratch"
}
trap cleanup EXIT
"${compose[@]}" up -d --build --wait --wait-timeout 90
verify() {
  test "$(curl -fsS http://127.0.0.1:8080/healthz)" = '{"status":"ok"}'
  test "$("${compose[@]}" exec -T envshelf id -u)" = 10001
  "${compose[@]}" exec -T envshelf test -s /data/envshelf.db
}
verify
before=$("${compose[@]}" exec -T envshelf sha256sum /data/envshelf.db)
first=$("${compose[@]}" ps -q envshelf)
"${compose[@]}" stop
test "$(docker inspect -f '{{.State.ExitCode}}' "$first")" = 0
"${compose[@]}" up -d --force-recreate --wait --wait-timeout 90
test "$first" != "$("${compose[@]}" ps -q envshelf)"
verify
test "$before" = "$("${compose[@]}" exec -T envshelf sha256sum /data/envshelf.db)"
echo 'Docker health, UID, graceful stop and persistence verified.'
