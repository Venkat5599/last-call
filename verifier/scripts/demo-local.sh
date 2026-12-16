#!/usr/bin/env bash
# Verifier demo on a throwaway local chain: it agrees with an honest proposal, then catches a
# wrong one and a tampered one and challenges both.
#
#   ./verifier/scripts/demo-local.sh
#
# Own ports (anvil 8650, API 8799) and own data dir (verifier/.demo/), so it does not disturb
# `make dev` or `make e2e`. Needs Foundry, Node 22+, python3, contracts/.env + .env.addresses
# (role keys, used only by deploy.sh; the roles are impersonated on anvil) and
# server/.env.local with CENTAUR_API_KEY. No key is printed.
#
# Steps
#   1. anvil + deploy (deployments/31337.json is restored on exit)
#   2. the server opens a real Backers market from live Centaur data, the chain is warped past
#      closesAt and the server proposes                       -> verifier check: agree
#   3. server restarted with its proposer idle; two Reason markets are opened on the same thesis
#      and proposed directly as the proposer role (anvil impersonation):
#        A: outcome YES while the thesis is still active, with an answer file that hashes right
#        B: the right outcome, but answerHash does not match the stored answer
#      -> verifier check (dry run): disagree, would challenge
#      -> verifier check --challenge (funded anvil test wallet): approve + challenge, on chain
#   4. the server's challenge responder re-reads and resolves; the chain status is printed
#   5. watch mode for two passes
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=../../scripts/lib.sh
. "$HERE/../../scripts/lib.sh"

ANVIL_PORT="${DEMO_ANVIL_PORT:-8650}"
API_PORT="${DEMO_API_PORT:-8799}"
RPC="http://127.0.0.1:$ANVIL_PORT"
API="http://127.0.0.1:$API_PORT"
WORK="$ROOT/verifier/.demo"
DEPLOY_FILE="$ROOT/contracts/deployments/31337.json"
VERIFY=(npx --prefix "$ROOT/verifier" tsx "$ROOT/verifier/src/cli.ts")
# anvil default account 3: a public test wallet, used as the independent watcher
WATCHER=0x90F79bf6EB2c4f870365E785982E1f101E93b906

need anvil cast node python3 curl
[ -f "$ROOT/contracts/.env" ] || die "contracts/.env missing (make -C contracts wallets)"
CENTAUR_KEY="$(env_get "$ROOT/server/.env.local" CENTAUR_API_KEY || true)"
[ -n "$CENTAUR_KEY" ] || die "no CENTAUR_API_KEY in server/.env.local"
port_busy "$ANVIL_PORT" && die "port $ANVIL_PORT in use"
port_busy "$API_PORT" && die "port $API_PORT in use"
ensure_node_modules "$ROOT/server" || die "npm ci failed in server/"
ensure_node_modules "$ROOT/verifier" || die "npm ci failed in verifier/"

rm -rf "$WORK"
mkdir -p "$WORK/data"
PIDS=""
DEPLOY_BACKUP=""
set -m
cleanup() {
  local code=$?
  trap - INT TERM EXIT
  local p
  for p in $PIDS; do kill -TERM -- "-$p" 2>/dev/null || kill -TERM "$p" 2>/dev/null || true; done
  if [ -n "$DEPLOY_BACKUP" ] && [ -f "$DEPLOY_BACKUP" ]; then cp "$DEPLOY_BACKUP" "$DEPLOY_FILE"; fi
  exit "$code"
}
trap cleanup INT TERM EXIT

first() { awk '{print $1}'; }
MARKET_SIG="markets(uint256)(uint64,uint8,uint32,uint32,uint64,uint16,uint256,uint256,uint8,uint8,bytes32,uint64,address)"
field() { cast call "$LASTCALL" "$MARKET_SIG" "$1" --rpc-url "$RPC" | sed -n "${2}p" | first; }
send_as() {
  local role="$1" from
  shift
  from="$(env_get "$ROOT/contracts/.env.addresses" "$role")"
  cast rpc anvil_impersonateAccount "$from" --rpc-url "$RPC" >/dev/null
  cast send --unlocked --from "$from" "$@" --rpc-url "$RPC" >/dev/null
}
warp_to() {
  local now
  now="$(cast block latest --field timestamp --rpc-url "$RPC")"
  cast rpc evm_increaseTime "$(($1 - now + 1))" --rpc-url "$RPC" >/dev/null
  cast rpc evm_mine --rpc-url "$RPC" >/dev/null
}
start_server() { # $1 = proposer interval (min)
  (
    cd "$ROOT/server"
    PORT="$API_PORT" RPC_URL="$RPC" CHAIN_ID=31337 DEPLOYMENT_FILE="$WORK/deployment.json" \
      DATA_DIR="$WORK/data" PUBLIC_BASE_URL="$API" JOBS=on \
      PROPOSER_INTERVAL_MIN="$1" OPENER_INTERVAL_MIN=1440 CHAIN_POLL_SEC=1 MAX_OPEN_PER_RUN=1 \
      exec npx tsx src/main.ts
  ) >>"$WORK/server.log" 2>&1 &
  SERVER_PID=$!
  PIDS="$PIDS $SERVER_PID"
  local i=0
  until curl -fsS --max-time 2 "$API/api/health" 2>/dev/null | grep -q '"ok":true'; do
    i=$((i + 1))
    [ "$i" -lt 120 ] || die "server not healthy; see verifier/.demo/server.log"
    sleep 0.5
  done
}
verify() { "${VERIFY[@]}" "$@" --rpc "$RPC" --deployment "$WORK/deployment.json" --api "$API" --env-file "$ROOT/server/.env.local"; }

say "== 1. anvil :$ANVIL_PORT + deploy"
anvil --port "$ANVIL_PORT" --chain-id 31337 >"$WORK/anvil.log" 2>&1 &
PIDS="$PIDS $!"
wait_rpc "$RPC" 15 || die "anvil did not start"
if [ -f "$DEPLOY_FILE" ]; then
  DEPLOY_BACKUP="$WORK/31337.json.orig"
  cp "$DEPLOY_FILE" "$DEPLOY_BACKUP"
fi
RPC_URL="$RPC" FORCE=1 CHALLENGE_WINDOW=900 "$ROOT/contracts/script/deploy.sh" local >"$WORK/deploy.log" 2>&1 || die "deploy failed; see verifier/.demo/deploy.log"
cp "$DEPLOY_FILE" "$WORK/deployment.json"
[ -n "$DEPLOY_BACKUP" ] && cp "$DEPLOY_BACKUP" "$DEPLOY_FILE"
LASTCALL="$(json_get "$WORK/deployment.json" lastCall)"
TOKEN="$(json_get "$WORK/deployment.json" token)"
say "LastCall $LASTCALL, token $TOKEN, challenge window 900 s"

say ""
say "== 2. server opens a real market from Centaur, warp past close, server proposes"
[ -f "$ROOT/server/data/replay.json" ] && cp "$ROOT/server/data/replay.json" "$WORK/data/replay.json"
start_server 0.05
i=0
until [ -f "$WORK/data/markets/0.json" ]; do
  i=$((i + 1))
  [ "$i" -lt 180 ] || die "server opened no market; see verifier/.demo/server.log"
  sleep 1
done
THESIS="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["thesisId"])' "$WORK/data/markets/0.json")"
say "market 0 opened on thesis $THESIS ($(grep -m1 'opener: market 0' "$WORK/server.log" | sed 's/.*opener: //'))"
warp_to "$(field 0 5)"
i=0
until [ "$(field 0 9)" != 0 ]; do
  i=$((i + 1))
  [ "$i" -lt 120 ] || die "server did not propose; see verifier/.demo/server.log"
  sleep 1
done
sleep 2 # let the API index the Proposed event
say "server proposed market 0: outcome $(field 0 10) (1 yes, 2 no, 3 invalid)"
say ""
say "\$ verifier check (dry run)"
set +e
verify check
say "exit $?"
set -e

say ""
say "== 3. wrong proposals, sent directly as the proposer role"
kill -TERM -- "-$SERVER_PID" 2>/dev/null || kill -TERM "$SERVER_PID" 2>/dev/null || true
sleep 1
# Proposer idle from here (one tick 2 s after start, before the new markets close); the
# challenge responder still runs on every chain poll.
start_server 1440
sleep 4
A="$(cast call "$LASTCALL" "marketCount()(uint256)" --rpc-url "$RPC" | first)"
B=$((A + 1))
NOW="$(cast block latest --field timestamp --rpc-url "$RPC")"
send_as OPENER "$LASTCALL" "openMarket(uint64,uint8,uint32,uint32,uint64)" "$THESIS" 1 0 0 "$((NOW + 60))"
send_as OPENER "$LASTCALL" "openMarket(uint64,uint8,uint32,uint32,uint64)" "$THESIS" 1 0 0 "$((NOW + 60))"
warp_to "$((NOW + 60))"
HEAD_NUM="$(cast block latest --field number --rpc-url "$RPC")"
HEAD_TS="$(cast block latest --field timestamp --rpc-url "$RPC")"
mk_answer() { # id outcome -> writes data/answers/<id>.json the way the server would
  python3 - "$1" "$2" "$THESIS" "$LASTCALL" "$HEAD_NUM" "$HEAD_TS" "$((NOW + 60))" "$WORK/data/answers/$1.json" <<'PY'
import datetime, json, os, sys
mid, outcome, thesis, lc, num, ts, closes, out = sys.argv[1:]
iso = lambda s: datetime.datetime.fromtimestamp(int(s), datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
a = {"kind": "reason", "marketId": int(mid), "thesisId": int(thesis), "chainId": 31337, "lastCall": lc,
     "readAt": iso(ts), "readBlock": {"number": int(num), "timestamp": int(ts), "time": iso(ts)}, "closesAt": iso(closes),
     "thesis": {"id": int(thesis), "status": "invalidated", "end": {"kind": "invalidated"}}, "mergedInto": None, "outcome": outcome}
os.makedirs(os.path.dirname(out), exist_ok=True)
open(out, "w").write(json.dumps(a, indent=2) + "\n")
PY
}
hash_file() { cast keccak "0x$(python3 -c 'import sys; print(open(sys.argv[1],"rb").read().hex())' "$1")"; }
# A: claims the thesis was proven wrong (YES); the answer file is consistent with its own hash.
mk_answer "$A" yes
send_as PROPOSER "$LASTCALL" "propose(uint256,uint8,bytes32,string)" "$A" 1 "$(hash_file "$WORK/data/answers/$A.json")" "$API/api/markets/$A/answer"
# B: proposes NO (the honest outcome for an active thesis) but commits to a hash of other bytes.
mk_answer "$B" no
send_as PROPOSER "$LASTCALL" "propose(uint256,uint8,bytes32,string)" "$B" 2 "$(cast keccak "not the answer")" "$API/api/markets/$B/answer"
sleep 3
say "market $A: proposed YES (reason market, thesis $THESIS), answer hash matches its file"
say "market $B: proposed NO, answerHash is keccak256(\"not the answer\")"
say ""
say "\$ verifier check (dry run)"
set +e
verify check
say "exit $?"
set -e

say ""
say "== funding the watcher wallet $WATCHER (anvil test account 3): faucet 1000 tokens"
cast send --unlocked --from "$WATCHER" "$TOKEN" "faucet()" --rpc-url "$RPC" >/dev/null
# The test key comes from anvil's own startup log; it is never printed.
VERIFIER_PRIVATE_KEY="$(python3 -c '
import re,sys
t=open(sys.argv[1]).read()
print(re.search(r"Private Keys.*?\(3\) (0x[0-9a-fA-F]{64})", t, re.S).group(1))' "$WORK/anvil.log")"
export VERIFIER_PRIVATE_KEY
say ""
say "\$ verifier check --challenge"
set +e
verify check --challenge
say "exit $?"
set -e
unset VERIFIER_PRIVATE_KEY

say ""
say "== 4. on chain after the challenges (status 0 open, 1 proposed, 2 challenged, 3 settled, 4 refunding)"
sleep 4 # the server's responder answers on its next chain poll
for id in "$A" "$B"; do
  say "market $id: status $(field "$id" 9), challenger $(field "$id" 13)"
done
say "watcher token balance: $(cast call "$TOKEN" "balanceOf(address)(uint256)" "$WATCHER" --rpc-url "$RPC" | first)"
grep 'responder:' "$WORK/server.log" | sed 's/^/server log: /' || true

say ""
say "== 5. watch mode (two passes, 6 s apart), then stop"
verify watch --interval-min 0.1 >"$WORK/watch.log" 2>&1 &
WATCH_PID=$!
PIDS="$PIDS $WATCH_PID"
sleep 12
kill -TERM -- "-$WATCH_PID" 2>/dev/null || kill -TERM "$WATCH_PID" 2>/dev/null || true
sleep 1
cat "$WORK/watch.log"
