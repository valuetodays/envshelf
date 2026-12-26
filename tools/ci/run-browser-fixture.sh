#!/usr/bin/env bash
set -euo pipefail
# Run from tools/perf-browser. Do not infer a measurement request from paths.
case "${1:-}" in
  false) npm run test:envshelf:cases -- standard large-fixture large-schedule u02-export ;;
  true) npm run test:envshelf ;;
  *) echo 'Expected explicit measurements flag true or false' >&2; exit 2 ;;
esac
