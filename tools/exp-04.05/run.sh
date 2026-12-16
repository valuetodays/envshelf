#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
exec python3 -B tools/exp-04.05/run.py
