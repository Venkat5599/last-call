#!/usr/bin/env bash
# Stop everything scripts/demo-prep.sh started, by the PIDs it wrote to .demo/pids.
# Each line is "<name> <pid>"; every process was started as its own process group leader,
# so the whole tree (npx -> tsx -> node) goes with it. Processes not in the file are left alone.
set -uo pipefail
# shellcheck source=scripts/lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"

PIDFILE="$ROOT/.demo/pids"
QUIET="${1:-}"
if [ ! -s "$PIDFILE" ]; then
  [ "$QUIET" = quiet ] || say "demo-stop: nothing to stop (.demo/pids is empty or missing)"
  exit 0
fi
stopped=""
while read -r name pid; do
  [ -n "${pid:-}" ] || continue
  if kill -0 "$pid" 2>/dev/null; then
    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
    stopped="$stopped $name($pid)"
  fi
done <"$PIDFILE"
sleep 1
while read -r name pid; do
  [ -n "${pid:-}" ] || continue
  kill -KILL -- "-$pid" 2>/dev/null || true
done <"$PIDFILE"
: >"$PIDFILE"
[ "$QUIET" = quiet ] && [ -z "$stopped" ] || say "demo-stop: stopped${stopped:- nothing (already gone)}"
