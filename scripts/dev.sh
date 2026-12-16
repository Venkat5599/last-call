#!/usr/bin/env bash
# One-command local run of Last Call:
#   anvil (8545) -> contracts deployed -> API server (8787) -> dashboard dev server (5173)
#   -> landing on a static server (8080, /app redirects to the dashboard, /api is proxied).
# Ctrl-C stops everything this script started. An anvil that was already running is left alone.
#
# Ports can be changed: ANVIL_PORT, API_PORT, DASH_PORT, WEB_PORT. A port that is already taken
# is not fatal: the next free one is used and printed (an EVM node with chain id 31337 already on
# ANVIL_PORT is reused instead).
# DASH_BYPASS_LOCK=auto (default) passes Vite's --bypass-lock when another Vite dev server for
# dashboard/ holds its command lock; 1 always passes it, 0 never does.
# Logs: .dev/*.log at the repo root.
set -euo pipefail
# shellcheck source=scripts/lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"

ANVIL_PORT="${ANVIL_PORT:-8545}"
API_PORT="${API_PORT:-8787}"
DASH_PORT="${DASH_PORT:-5173}"
WEB_PORT="${WEB_PORT:-8080}"
LOGS="$ROOT/.dev"
mkdir -p "$LOGS"

need anvil cast forge node npm python3 curl

# Pick free ports up front: the server's CORS list and the dashboard's links need the final ones.
pick_port() { # pick_port NAME WANTED TAKEN
  local got
  got="$(free_port "$2" "$3")" || die "no free port near $2 for $1; set ${1}_PORT"
  [ "$got" = "$2" ] || say "$1: port $2 is taken; using $got" >&2
  printf '%s' "$got"
}
if ! rpc_up "http://127.0.0.1:$ANVIL_PORT" && port_busy "$ANVIL_PORT"; then
  ANVIL_PORT="$(pick_port ANVIL "$ANVIL_PORT" "")"
fi
API_PORT="$(pick_port API "$API_PORT" "$ANVIL_PORT")"
DASH_PORT="$(pick_port DASH "$DASH_PORT" "$ANVIL_PORT $API_PORT")"
WEB_PORT="$(pick_port WEB "$WEB_PORT" "$ANVIL_PORT $API_PORT $DASH_PORT")"
RPC="http://127.0.0.1:$ANVIL_PORT"

[ -f "$ROOT/contracts/.env" ] || die "contracts/.env missing. Create the role wallets first: make -C contracts wallets"
[ -f "$ROOT/contracts/.env.addresses" ] || die "contracts/.env.addresses missing: make -C contracts wallets"

PIDS=""
NAMES=""
# Each background job gets its own process group, so the whole tree (npm -> tsx -> node) can be stopped.
set -m

cleanup() {
  local code=$?
  trap - INT TERM EXIT
  if [ -n "$PIDS" ]; then
    say ""
    say "stopping:$NAMES"
    exec 2>/dev/null # hide the shell's "Terminated" job notices
    local p
    for p in $PIDS; do kill -TERM -- "-$p" 2>/dev/null || kill -TERM "$p" 2>/dev/null || true; done
    sleep 1
    for p in $PIDS; do kill -KILL -- "-$p" 2>/dev/null || true; done
  fi
  exit "$code"
}
trap cleanup INT TERM EXIT

# start NAME LOGFILE CMD...  (runs in the background, remembers the pid)
start() {
  local name="$1" log="$2"
  shift 2
  "$@" >"$log" 2>&1 &
  PIDS="$PIDS $!"
  NAMES="$NAMES $name"
}

# 1. anvil
if rpc_up "$RPC"; then
  chain="$(cast chain-id --rpc-url "$RPC")"
  [ "$chain" = 31337 ] || die "port $ANVIL_PORT answers with chain id $chain, expected 31337"
  say "anvil: already running on $ANVIL_PORT (left running on exit)"
elif port_busy "$ANVIL_PORT"; then
  die "port $ANVIL_PORT is taken by something that is not an EVM node"
else
  start anvil "$LOGS/anvil.log" anvil --port "$ANVIL_PORT" --chain-id 31337
  wait_rpc "$RPC" 15 || die "anvil did not start; see .dev/anvil.log"
  say "anvil: started on $ANVIL_PORT"
fi

# 2. contracts: deploy.sh redeploys when deployments/31337.json is missing or has no code behind it
# (a fresh or reset anvil). It reads keys from contracts/.env and never prints them.
DEPLOYMENT="$ROOT/contracts/deployments/31337.json"
need_deploy=1
if [ -f "$DEPLOYMENT" ]; then
  lc="$(json_get "$DEPLOYMENT" lastCall)"
  if [ "$(cast code "$lc" --rpc-url "$RPC")" != "0x" ]; then need_deploy=0; fi
fi
if [ "$need_deploy" = 1 ]; then
  say "contracts: deploying to the local chain"
  RPC_URL="$RPC" CHALLENGE_WINDOW="${CHALLENGE_WINDOW:-120}" "$ROOT/contracts/script/deploy.sh" local >"$LOGS/deploy.log" 2>&1 ||
    die "deploy failed; see .dev/deploy.log"
fi
LASTCALL="$(json_get "$DEPLOYMENT" lastCall)"
TOKEN="$(json_get "$DEPLOYMENT" token)"
say "contracts: LastCall $LASTCALL, TestToken $TOKEN"

# 3. API server
API_STATUS="not started"
if entry="$(server_entry)"; then
  if port_busy "$API_PORT"; then
    API_STATUS="port $API_PORT already in use; using whatever runs there"
  else
    ensure_node_modules "$ROOT/server" || die "npm install failed in server/"
    (
      cd "$ROOT/server"
      PORT="$API_PORT" RPC_URL="$RPC" CHAIN_ID=31337 DEPLOYMENT_FILE="$DEPLOYMENT" \
        PUBLIC_BASE_URL="http://localhost:$API_PORT" \
        DASHBOARD_ORIGIN="http://localhost:$DASH_PORT,http://127.0.0.1:$DASH_PORT,http://localhost:$WEB_PORT" \
        exec npx tsx watch "$entry"
    ) >"$LOGS/server.log" 2>&1 &
    PIDS="$PIDS $!"
    NAMES="$NAMES server"
    if wait_http "http://127.0.0.1:$API_PORT/api/health" 45; then
      API_STATUS="ok"
    else
      API_STATUS="not answering /api/health yet; see .dev/server.log"
    fi
  fi
else
  API_STATUS="server/src/main.ts not found; API not started"
fi

# 4. dashboard (Vite, base /app/)
DASH_STATUS="not started"
if [ -f "$ROOT/dashboard/package.json" ]; then
  if port_busy "$DASH_PORT"; then
    DASH_STATUS="port $DASH_PORT already in use"
  else
    ensure_node_modules "$ROOT/dashboard" || die "npm install failed in dashboard/"
    BYPASS=""
    case "${DASH_BYPASS_LOCK:-auto}" in
      1) BYPASS=1 ;;
      0) ;;
      *) if vite_lock_held "$ROOT/dashboard"; then
        BYPASS=1
        say "dashboard: another Vite dev server runs for dashboard/; starting this one with --bypass-lock"
      fi ;;
    esac
    (
      cd "$ROOT/dashboard"
      # --bypass-lock lets this run next to another Vite dev server of the same project (Vite 8 lock).
      if [ -n "$BYPASS" ]; then set -- --bypass-lock; else set --; fi
      VITE_API_BASE="http://localhost:$API_PORT" VITE_SITE_URL="http://localhost:$WEB_PORT/" \
        exec npx vite --port "$DASH_PORT" --strictPort --host 127.0.0.1 "$@"
    ) >"$LOGS/dashboard.log" 2>&1 &
    PIDS="$PIDS $!"
    NAMES="$NAMES dashboard"
    if wait_http "http://127.0.0.1:$DASH_PORT/app/" 45; then
      DASH_STATUS="ok"
    elif grep -q "another Vite dev process" "$LOGS/dashboard.log" 2>/dev/null; then
      DASH_STATUS="another Vite dev server runs for dashboard/; rerun with DASH_BYPASS_LOCK=1"
    else
      DASH_STATUS="not answering; see .dev/dashboard.log"
    fi
  fi
else
  DASH_STATUS="dashboard/package.json not found"
fi

# 5. landing (static), /app -> dashboard dev server, /api -> API server
WEB_STATUS="not started"
if port_busy "$WEB_PORT"; then
  WEB_STATUS="port $WEB_PORT already in use"
else
  start web "$LOGS/web.log" env PORT="$WEB_PORT" API_URL="http://127.0.0.1:$API_PORT" \
    APP_REDIRECT="http://localhost:$DASH_PORT" node "$ROOT/scripts/serve.mjs"
  if wait_http "http://127.0.0.1:$WEB_PORT/" 10; then WEB_STATUS="ok"; else WEB_STATUS="not answering; see .dev/web.log"; fi
fi

say ""
say "Last Call is running locally"
say "  landing     http://localhost:$WEB_PORT/          ($WEB_STATUS)"
say "  dashboard   http://localhost:$DASH_PORT/app/      ($DASH_STATUS)"
say "  API         http://localhost:$API_PORT/api/health  ($API_STATUS)"
say "  chain       $RPC  (chain id 31337)"
say "  logs        .dev/*.log"
say ""
say "Wallet: add network RPC $RPC, chain id 31337. Ctrl-C stops everything started here."

# Stay up until Ctrl-C; report a child that dies on its own.
while true; do
  for p in $PIDS; do
    if ! kill -0 "$p" 2>/dev/null; then
      warn "a process (pid $p) exited; see .dev/*.log"
      PIDS="$(printf '%s' "$PIDS" | sed "s/ $p\$//; s/ $p / /")"
    fi
  done
  sleep 2
done
