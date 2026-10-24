#!/usr/bin/env bash
# Build the map into this port's own folder and serve it on a port this run owns. Prints the URL when it answers.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../../.." && pwd)"
PORT="${PORT:-4173}"
RUN="$ROOT/.verify/run-$PORT"
mkdir -p "$RUN"
if [ -f "$RUN/pid" ] && kill -0 "$(cat "$RUN/pid")" 2>/dev/null; then
  echo "already serving on $PORT (pid $(cat "$RUN/pid")); run stop.sh first" >&2; exit 1
fi
if curl -sf "http://localhost:$PORT/" >/dev/null 2>&1; then
  echo "port $PORT is answering but was not started by this skill; pick another PORT" >&2; exit 1
fi
cd "$ROOT"
npx vite build --logLevel error --outDir "$RUN/dist" --emptyOutDir
setsid nohup npx vite preview --port "$PORT" --strictPort --outDir "$RUN/dist" > "$RUN/server.log" 2>&1 &
echo $! > "$RUN/pid"
"$(dirname "$0")/source-hash.sh" > "$RUN/source"
for _ in $(seq 1 40); do
  if curl -sf "http://localhost:$PORT/" >/dev/null; then echo "http://localhost:$PORT/"; exit 0; fi
  sleep 0.25
done
echo "server did not answer; see $RUN/server.log" >&2; exit 1
