#!/usr/bin/env bash
# Read-only: is the instance on PORT ours, up, built from the current checkout, and does the game boot?
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../../../.." && pwd)"
PORT="${PORT:-4173}"
RUN="$ROOT/.verify/run-$PORT"
ok=1
if [ -f "$RUN/pid" ] && kill -0 "$(cat "$RUN/pid")" 2>/dev/null; then echo "server: ours, pid $(cat "$RUN/pid")"; else echo "server: not started by serve.sh"; ok=0; fi
if curl -sf "http://localhost:$PORT/" >/dev/null; then echo "port $PORT: answering"; else echo "port $PORT: no answer"; ok=0; fi
built="$(cat "$RUN/rev" 2>/dev/null || echo none)"; head="$(cd "$ROOT" && git rev-parse --short HEAD)"
dirty="$(cd "$ROOT" && git status --porcelain -- src index.html data-build/out | head -1)"
echo "build: $built, checkout: $head${dirty:+ (uncommitted changes in src or data: rebuild with stop.sh then serve.sh)}"
[ "$ok" = 1 ] && PORT="$PORT" node "$(dirname "$0")/drive.cjs" --boot-only
