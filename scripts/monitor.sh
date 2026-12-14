#!/bin/sh
# Logs CPU and RAM of the API process and of the Postgres container once a second
# until Ctrl+C. Start it in its own terminal right before `make load`.
#
#   scripts/monitor.sh results/after-x6
#     → results/after-x6-node-cpu-ram.log  (ps: %CPU summed over threads, RSS in KB)
#     → results/after-x6-pg-cpu-ram.log    (docker stats: name, CPU %, memory)
set -eu

PREFIX=${1:?usage: scripts/monitor.sh results/<name>}
CONTAINER=${PG_CONTAINER:-task-tracker-db_test-1}

PID=$(pgrep -f 'node.*src/server.js' | head -n 1 || true)
if [ -z "$PID" ]; then
  echo "API process not found: start it with 'make serve' first" >&2
  exit 1
fi

NODE_LOG="$PREFIX-node-cpu-ram.log"
PG_LOG="$PREFIX-pg-cpu-ram.log"
echo "node pid $PID → $NODE_LOG"
echo "container $CONTAINER → $PG_LOG"
echo "Ctrl+C to stop"

docker stats --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}}' "$CONTAINER" > "$PG_LOG" &
STATS_PID=$!
trap 'kill $STATS_PID 2>/dev/null; exit 0' INT TERM

: > "$NODE_LOG"
while kill -0 "$PID" 2>/dev/null; do
  ps -o %cpu=,rss= -p "$PID" >> "$NODE_LOG"
  sleep 1
done
kill $STATS_PID 2>/dev/null
