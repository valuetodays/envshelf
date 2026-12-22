#!/usr/bin/env bash
# Run from the repository root with an unused loopback port 8080.
set -euo pipefail
scratch=$(mktemp -d)
export ENVSHELF_USERNAME=smoke
initial_password=Aa1$(openssl rand -hex 24)
export ENVSHELF_PASSWORD="$initial_password"
export ENVSHELF_ORIGIN=''
export ENVSHELF_METRICS_ENABLED=true
export ENVSHELF_METRICS_ALLOWED_IPS=''
export ENVSHELF_MASTER_KEY_FILE="$scratch/key"
openssl rand -base64 32 > "$ENVSHELF_MASTER_KEY_FILE"
# The temporary parent is private. Allow the container UID to read the mount.
chmod 0444 "$ENVSHELF_MASTER_KEY_FILE"
compose=(docker compose -p "envshelf-smoke-$(basename "$scratch" | tr '[:upper:].' '[:lower:]-')" -f deploy/compose.yaml)
cleanup() {
  "${compose[@]}" down -v
  rm -f "$ENVSHELF_MASTER_KEY_FILE" "$scratch/image.yaml"
  rmdir "$scratch"
}
trap cleanup EXIT
build_args=(--build)
recreate_args=()
if [[ -n "${ENVSHELF_SMOKE_IMAGE:-}" ]]; then
  # Test the already-built image, not a second Dockerfile build or registry pull.
  cat > "$scratch/image.yaml" <<'YAML'
services:
  envshelf:
    image: ${ENVSHELF_SMOKE_IMAGE:?Set the prebuilt smoke image}
    pull_policy: never
YAML
  docker image inspect "$ENVSHELF_SMOKE_IMAGE" >/dev/null
  compose+=(-f "$scratch/image.yaml")
  build_args=(--no-build)
  recreate_args=(--no-build)
  expected_image=$(docker image inspect -f '{{.Id}}' "$ENVSHELF_SMOKE_IMAGE")
fi
"${compose[@]}" up -d "${build_args[@]}" --wait --wait-timeout 90
verify() {
  if [[ -n "${ENVSHELF_SMOKE_IMAGE:-}" ]]; then
    container_id=$("${compose[@]}" ps -q envshelf)
    test "$(docker inspect -f '{{.Image}}' "$container_id")" = "$expected_image"
  fi
  test "$(curl -fsS http://127.0.0.1:8080/healthz)" = '{"status":"ok"}'
  version=$("${compose[@]}" exec -T envshelf envshelf version)
  curl -fsS http://127.0.0.1:8080/info | python3 -c '
import json, re, sys
from datetime import datetime
info = json.load(sys.stdin)
assert set(info) == {"version", "gitCommit", "startedAt", "uptimeSeconds", "goVersion", "os", "arch"}
assert "EnvShelf " + info["version"] == sys.argv[1]
assert info["gitCommit"] == "unknown" or re.fullmatch(r"[0-9a-f]{40}", info["gitCommit"])
if sys.argv[2]:
    assert info["gitCommit"] == sys.argv[2]
assert datetime.fromisoformat(info["startedAt"]).utcoffset().total_seconds() == 0
assert isinstance(info["uptimeSeconds"], (float, int)) and info["uptimeSeconds"] >= 0
assert info["goVersion"].startswith("go") and info["os"] == "linux" and info["arch"]
' "$version" "${ENVSHELF_SMOKE_GIT_COMMIT:-}"
  echo 'Runtime info version, revision and process metadata verified.'
  test "$("${compose[@]}" exec -T envshelf id -u)" = 10001
  "${compose[@]}" exec -T envshelf test -s /data/envshelf.db
}
verify
before=$("${compose[@]}" exec -T envshelf sha256sum /data/envshelf.db)
first=$("${compose[@]}" ps -q envshelf)
"${compose[@]}" stop
test "$(docker inspect -f '{{.State.ExitCode}}' "$first")" = 0
export ENVSHELF_USERNAME=''
export ENVSHELF_PASSWORD=''
"${compose[@]}" up -d "${recreate_args[@]}" --force-recreate --wait --wait-timeout 90
test "$first" != "$("${compose[@]}" ps -q envshelf)"
verify
test "$before" = "$("${compose[@]}" exec -T envshelf sha256sum /data/envshelf.db)"
# Authenticate only after the byte-for-byte persistence check. Login writes a session.
origin=http://127.0.0.1:8080
api="$origin/api/v1"
headers=(-H "Origin: $origin" -H 'Content-Type: application/json')
login() {
  local password=$1
  shift
  printf '{"username":"smoke","password":"%s"}' "$password" |
    curl -sS "${headers[@]}" --data-binary @- "$api/auth/login" "$@"
}
login "$initial_password" -f | grep -q '"id":1,'
echo 'Docker health, UID, graceful stop and persistence verified.'
echo 'Original sign-in verified after recreation without bootstrap credentials.'

# Keep credentials out of curl arguments and the session cookie in memory.
cookies=$(login "$initial_password" -f -c - -o /dev/null)
core_post() {
  curl -fsS "${headers[@]}" -b <(printf '%s\n' "$cookies") --data-binary @- "$api/$1"
}
probe=$(openssl rand -hex 22)
printf '{"name":"smoke"}' | core_post folders > /dev/null
printf '{"name":"dev"}' | core_post folders/1/collections > /dev/null
printf '{"key":"CHECK","value":"%s"}' "$probe" | core_post collections/1/variables > /dev/null
reject_password() {
  local result
  result=$(printf '{"username":"test","password":"%s"}' "$1" |
    curl -sS "${headers[@]}" -b <(printf '%s\n' "$cookies") --data-binary @- "$api/users" -w '%{http_code}')
  test "$result" = "$(printf '{"code":"%s"}\n400' "$2")"
}
reject_password 'Aa1short' password_length
reject_password "Aa1$(printf '%070d' 0)" password_bytes
reject_password "Aa1xy$(printf '🔐%.0s' {1..17})" password_bytes
reject_password 'synthetic-123' password_upper
reject_password 'SYNTHETIC-123' password_lower
reject_password 'synthetic-Abc' password_digit
reject_password 'synthetic-A1\n' password_control
reject_password '            ' password_blank
changed_password="Aa1!$(openssl rand -hex 24)"
status=$(printf '{"currentPassword":"%s","password":"%s"}' "$initial_password" "$changed_password" |
  curl -fsS "${headers[@]}" -b <(printf '%s\n' "$cookies") -X PUT --data-binary @- "$api/auth/password" -o /dev/null -w '%{http_code}')
test "$status" = 204
test "$(curl -sS -b <(printf '%s\n' "$cookies") "$api/auth/me" -o /dev/null -w '%{http_code}')" = 401
export ENVSHELF_USERNAME=smoke
export ENVSHELF_PASSWORD="$initial_password"
"${compose[@]}" up -d "${recreate_args[@]}" --force-recreate --wait --wait-timeout 90
verify
test "$(login "$initial_password" -o /dev/null -w '%{http_code}')" = 401
login "$changed_password" -f | grep -q '"id":1,'
echo 'Password policy, revocation and changed login after recreation verified.'
cookies=$(login "$changed_password" -f -c - -o /dev/null)
test "$(printf '{"purpose":"reveal"}' | core_post variables/1/reveal)" = "$(printf '{"id":1,"value":"%s"}' "$probe")"
echo 'Encrypted variable survived container recreation.'

# Online backup and offline restore through the real container CLI. The
# backup is intentionally in the private disposable data volume.
"${compose[@]}" exec -T envshelf envshelf backup --output /data/smoke-backup.db
if "${compose[@]}" exec -T envshelf envshelf restore --input /data/smoke-backup.db --replace; then
  echo 'Unsafe live restore succeeded' >&2
  exit 1
fi
"${compose[@]}" stop
"${compose[@]}" run --rm --no-deps envshelf restore --input /data/smoke-backup.db --replace
"${compose[@]}" up -d "${recreate_args[@]}" --wait --wait-timeout 90
verify
test "$(curl -sS -b <(printf '%s\n' "$cookies") "$api/auth/me" -o /dev/null -w '%{http_code}')" = 401
cookies=$(login "$changed_password" -f -c - -o /dev/null)
test "$(printf '{"purpose":"reveal"}' | core_post variables/1/reveal)" = "$(printf '{"id":1,"value":"%s"}' "$probe")"
echo 'Docker online backup, live-restore rejection and offline restore verified.'
