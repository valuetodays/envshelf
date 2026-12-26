#!/usr/bin/env bash
set -euo pipefail
# Run from tools/perf-browser. Closed routing; never infer measurements.
if [[ "$#" != 3 ]]; then
  echo 'Expected three explicit selection flags' >&2
  exit 2
fi
case "${1:-}:${2:-}:${3:-}" in
  false:false:false) npm run test:envshelf:cases -- u02-export ;;
  false:false:true) npm run test:envshelf:cases -- standard u02-export ;;
  false:true:true) npm run test:envshelf:cases -- standard large-fixture large-schedule u02-export ;;
  true:true:true) npm run test:envshelf ;;
  *) echo 'Invalid measurement:regression:driver-standard flags' >&2; exit 2 ;;
esac
