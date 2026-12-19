#!/usr/bin/env bash
set -euo pipefail
script="$(dirname "$0")/check-fixed-tags.sh"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
cat > "$scratch/curl" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
for arg in "$@"; do
  case "$arg" in
    https://auth.docker.io/token)
      if [[ "${TEST_AUTH_FAIL:-0}" == 1 ]]; then
        exit 22
      fi
      printf '{"token":"synthetic"}\n'
      exit 0
      ;;
    */exampleuser/envshelf/manifests/v0.0.1)
      printf '%s' "${TEST_FIRST:-404}"
      exit 0
      ;;
    */exampleuser/envshelf/manifests/v0.0.1-2026-12-19T01_00_00)
      printf '%s' "${TEST_SECOND:-404}"
      exit 0
      ;;
  esac
done
exit 99
MOCK
chmod 700 "$scratch/curl"
export PATH="$scratch:$PATH"
repository=exampleuser/envshelf
tag=v0.0.1
dated="$tag-2026-12-19T01_00_00"
bash "$script" "$repository" "$tag" "$dated"
expect_failure() {
  if "$@" >/dev/null 2>&1; then
    printf 'Unexpected success for registry rejection case.\n' >&2
    exit 1
  fi
}
for status in 200 401 403 429 500; do
  expect_failure env TEST_FIRST="$status" bash "$script" "$repository" "$tag" "$dated"
  expect_failure env TEST_SECOND="$status" bash "$script" "$repository" "$tag" "$dated"
done
expect_failure env TEST_AUTH_FAIL=1 bash "$script" "$repository" "$tag" "$dated"
expect_failure bash "$script" "$repository" "$tag" invalid
expect_failure bash "$script" 'invalid/other' "$tag" "$dated"
printf 'Fixed-tag preflight tests passed (mocked registry).\n'
