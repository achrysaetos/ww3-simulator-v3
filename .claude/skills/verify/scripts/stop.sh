#!/usr/bin/env bash
# Stop the server this skill started on PORT. Evidence under .verify/evidence is kept.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../../../.." && pwd)"
PORT="${PORT:-4173}"
RUN="$ROOT/.verify/run-$PORT"
if [ -f "$RUN/pid" ]; then
  pid="$(cat "$RUN/pid")"
  kill -- "-$pid" 2>/dev/null || kill "$pid" 2>/dev/null
  echo "stopped pid $pid"
fi
rm -rf "$RUN"
