#!/usr/bin/env bash
# Click-only local demo of Last Call: prepares a chain with markets in every state the dashboard
# shows, then leaves anvil, the API server (jobs on) and the single-origin site running.
#
#   make demo        (this script)       make demo-stop   (kills what it started)
#
# What it builds, on a fresh anvil (8545, chain 31337, a block every 2 s):
#   B  settled    the server's opener opens a Backers market from live Centaur data, three anvil
#                 test accounts stake both sides, the chain is warped past closesAt, the server's
#                 proposer proposes from a fresh Centaur read, the 120 s window passes, the market
#                 settles and the winners claim.
#   C  reversed   the server's opener opens a Reason market, three accounts stake, the chain is
#                 warped past closesAt and a WRONG outcome is proposed as the proposer role (anvil
#                 impersonation, server proposer idle). The verifier CLI (anvil account 3) catches
#                 it and challenges; the server's responder re-reads Centaur and upholds the
#                 challenge: the market refunds.
#   A  open       the server is restarted for good (jobs on); its opener opens two more Backers
#                 markets from live theses and three accounts stake both sides.
#
# Idempotent: every run stops the previous demo (.demo/pids), starts a fresh anvil and a fresh
# data dir (.demo/data). contracts/deployments/31337.json is restored after the deploy; the demo
# uses its own copy (.demo/deployment.json).
#
# Keys: role keys stay in contracts/.env (read by deploy.sh; roles are impersonated on anvil).
# The verifier signs with anvil's public test account 3, read from anvil's own log. Nothing
# from contracts/.env or server/.env.local is printed.
set -euo pipefail
# shellcheck source=scripts/lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"

ANVIL_PORT=8545
API_PORT=8787
WEB_PORT=8080
RPC="http://127.0.0.1:$ANVIL_PORT"
API="http://127.0.0.1:$API_PORT"
SITE="http://localhost:$WEB_PORT"
WINDOW=120
DEMO="$ROOT/.demo"
DATA="$DEMO/data"
DEPLOY_FILE="$ROOT/contracts/deployments/31337.json"
DEMO_DEPLOY="$DEMO/deployment.json"
PIDFILE="$DEMO/pids"
VERIFY=(npx --prefix "$ROOT/verifier" tsx "$ROOT/verifier/src/cli.ts")

# anvil default accounts (public test wallets of anvil's default mnemonic)
STAKERS="0x70997970C51812dc3A010C7d01b50e0d17dc79C8 0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC 0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65"
WATCHER=0x90F79bf6EB2c4f870365E785982E1f101E93b906 # account 3: the independent verifier
CAMERA=0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc  # account 5: left untouched for MetaMask

need anvil cast forge node npm python3 curl
[ -f "$ROOT/contracts/.env" ] || die "contracts/.env missing (make -C contracts wallets)"
[ -f "$ROOT/contracts/.env.addresses" ] || die "contracts/.env.addresses missing (make -C contracts wallets)"
[ -n "$(env_get "$ROOT/server/.env.local" CENTAUR_API_KEY || true)" ] || die "no CENTAUR_API_KEY in server/.env.local"
[ -f "$ROOT/server/data/replay.json" ] || die "server/data/replay.json missing (npm --prefix server run replay)"

step() { printf '\n== %s\n' "$*"; }

# ------------------------------------------------------------------ 0. clean slate
step "0. stopping a previous demo, checking ports"
"$ROOT/scripts/demo-stop.sh" quiet
sleep 1
for p in $ANVIL_PORT $API_PORT $WEB_PORT; do
  port_busy "$p" && die "port $p is in use by something this demo did not start; stop it (make demo-stop only stops the demo's own processes)"
done
rm -rf "$DEMO"
mkdir -p "$DATA"
: >"$PIDFILE"
cp "$ROOT/server/data/replay.json" "$DATA/replay.json"
ensure_node_modules "$ROOT/server" || die "npm ci failed in server/"
ensure_node_modules "$ROOT/verifier" || die "npm ci failed in verifier/"
ensure_node_modules "$ROOT/dashboard" || die "npm ci failed in dashboard/"

# Background processes outlive this script: nohup, own process group (set -m), stdin closed.
set -m
# launch NAME LOG CMD...
launch() {
  local name="$1" log="$2"
  shift 2
  nohup "$@" >"$log" 2>&1 </dev/null &
  LAST_PID=$!
  printf '%s %s\n' "$name" "$LAST_PID" >>"$PIDFILE"
}
forget_pid() { # drop a stopped pid from the pid file
  python3 - "$PIDFILE" "$1" <<'PY'
import sys
f, pid = sys.argv[1], sys.argv[2]
lines = [l for l in open(f) if l.split()[-1:] != [pid]]
open(f, "w").writelines(lines)
PY
}

# ------------------------------------------------------------------ 1. dashboard + site
step "1. dashboard build (VITE_API_BASE empty: same origin) and the site on :$WEB_PORT"
(cd "$ROOT/dashboard" && VITE_API_BASE='' VITE_SITE_URL="$SITE/" npm run build >"$DEMO/build.log" 2>&1) || die "dashboard build failed; see .demo/build.log"
launch web "$DEMO/web.log" env PORT="$WEB_PORT" API_URL="$API" node "$ROOT/scripts/serve.mjs"
wait_http "http://127.0.0.1:$WEB_PORT/" 15 || die "site did not start; see .demo/web.log"
say "site: $SITE (landing), $SITE/app/ (dashboard), /api proxied to $API"

# ------------------------------------------------------------------ 2. chain + deploy
step "2. anvil :$ANVIL_PORT (chain 31337, block time 2 s) + deploy (challenge window ${WINDOW}s)"
launch anvil "$DEMO/anvil.log" anvil --port "$ANVIL_PORT" --chain-id 31337 --block-time 2
wait_rpc "$RPC" 15 || die "anvil did not start; see .demo/anvil.log"
DEPLOY_BACKUP=""
if [ -f "$DEPLOY_FILE" ]; then
  DEPLOY_BACKUP="$DEMO/31337.json.orig"
  cp "$DEPLOY_FILE" "$DEPLOY_BACKUP"
fi
restore_deploy() { [ -n "$DEPLOY_BACKUP" ] && [ -f "$DEPLOY_BACKUP" ] && cp "$DEPLOY_BACKUP" "$DEPLOY_FILE" || true; }
trap restore_deploy EXIT
RPC_URL="$RPC" FORCE=1 CHALLENGE_WINDOW="$WINDOW" "$ROOT/contracts/script/deploy.sh" local >"$DEMO/deploy.log" 2>&1 || die "deploy failed; see .demo/deploy.log"
cp "$DEPLOY_FILE" "$DEMO_DEPLOY"
restore_deploy
LASTCALL="$(json_get "$DEMO_DEPLOY" lastCall)"
TOKEN="$(json_get "$DEMO_DEPLOY" token)"
[ "$(cast code "$LASTCALL" --rpc-url "$RPC")" != 0x ] || die "no code at $LASTCALL"
say "LastCall $LASTCALL, TestToken $TOKEN, window $(cast call "$LASTCALL" "CHALLENGE_WINDOW()(uint64)" --rpc-url "$RPC" | awk '{print $1}')s"

# ------------------------------------------------------------------ chain helpers
first() { awk '{print $1}'; }
MARKET_SIG="markets(uint256)(uint64,uint8,uint32,uint32,uint64,uint16,uint256,uint256,uint8,uint8,bytes32,uint64,address)"
# field ID N: 1 thesisId 2 kind 5 closesAt 6 estimate 7 yesPool 8 noPool 9 status 10 proposed 12 challengeEndsAt 13 challenger
field() { cast call "$LASTCALL" "$MARKET_SIG" "$1" --rpc-url "$RPC" | sed -n "${2}p" | first; }
count() { cast call "$LASTCALL" "marketCount()(uint256)" --rpc-url "$RPC" | first; }
tok() { python3 -c 'import sys; print(int(sys.argv[1]) * 10**18)' "$1"; }
send_from() {
  local who="$1"
  shift
  cast send --unlocked --from "$who" "$@" --rpc-url "$RPC" >/dev/null
}
send_as() { # role from contracts/.env.addresses, impersonated: no key is read
  local role="$1" from
  shift
  from="$(env_get "$ROOT/contracts/.env.addresses" "$role")"
  cast rpc anvil_impersonateAccount "$from" --rpc-url "$RPC" >/dev/null
  cast send --unlocked --from "$from" "$@" --rpc-url "$RPC" >/dev/null
}
warp_to() {
  local now
  now="$(cast block latest --field timestamp --rpc-url "$RPC")"
  [ "$1" -gt "$now" ] && cast rpc evm_increaseTime "$(($1 - now + 1))" --rpc-url "$RPC" >/dev/null
  cast rpc evm_mine --rpc-url "$RPC" >/dev/null
}
wait_until() { # wait_until SECONDS WHAT CMD... (CMD returns 0 when done)
  local secs="$1" what="$2" i=0
  shift 2
  until "$@"; do
    i=$((i + 1))
    [ "$i" -lt "$secs" ] || die "timed out after ${secs}s waiting for $what; see .demo/server.log"
    sleep 1
  done
}
status_is() { [ "$(field "$1" 9)" = "$2" ]; }
status_not() { [ "$(field "$1" 9)" != "$2" ]; }
count_ge() { [ "$(count)" -ge "$1" ]; }
STATUS_NAMES=(open proposed challenged settled refunding)
OUTCOME_NAMES=(none yes no invalid)
# stake MARKET "YES NO" "YES NO" "YES NO" (whole tokens, one pair per staker)
stake_all() {
  local id="$1" i=0 who pair y n
  shift
  for who in $STAKERS; do
    i=$((i + 1))
    eval "pair=\${$i}"
    y="${pair% *}"
    n="${pair#* }"
    [ "$y" = 0 ] || send_from "$who" "$LASTCALL" "stake(uint256,bool,uint256)" "$id" true "$(tok "$y")"
    [ "$n" = 0 ] || send_from "$who" "$LASTCALL" "stake(uint256,bool,uint256)" "$id" false "$(tok "$n")"
  done
  say "market $id: yes pool $(python3 -c 'import sys; print(int(sys.argv[1])//10**18)' "$(field "$id" 7)"), no pool $(python3 -c 'import sys; print(int(sys.argv[1])//10**18)' "$(field "$id" 8)") tokens"
}

# ------------------------------------------------------------------ server
SERVER_PID=""
start_server() { # start_server LABEL then KEY=VALUE overrides for the job settings
  local label="$1"
  shift
  printf '\n---- server (%s) %s\n' "$label" "$*" >>"$DEMO/server.log"
  (
    cd "$ROOT/server"
    exec nohup env PORT="$API_PORT" RPC_URL="$RPC" CHAIN_ID=31337 DEPLOYMENT_FILE="$DEMO_DEPLOY" \
      DATA_DIR="$DATA" PUBLIC_BASE_URL="$SITE" DASHBOARD_ORIGIN="$SITE,http://127.0.0.1:$WEB_PORT" JOBS=on \
      "$@" npx tsx src/main.ts
  ) >>"$DEMO/server.log" 2>&1 </dev/null &
  SERVER_PID=$!
  printf 'server %s\n' "$SERVER_PID" >>"$PIDFILE"
  local i=0
  until curl -fsS --max-time 2 "$API/api/health" 2>/dev/null | grep -q '"ok":true'; do
    i=$((i + 1))
    [ "$i" -lt 120 ] || die "server not healthy; see .demo/server.log"
    sleep 0.5
  done
}
stop_server() {
  [ -n "$SERVER_PID" ] || return 0
  kill -TERM -- "-$SERVER_PID" 2>/dev/null || kill -TERM "$SERVER_PID" 2>/dev/null || true
  local i=0
  while port_busy "$API_PORT" && [ "$i" -lt 40 ]; do
    sleep 0.25
    i=$((i + 1))
  done
  kill -KILL -- "-$SERVER_PID" 2>/dev/null || true
  forget_pid "$SERVER_PID"
  SERVER_PID=""
}

step "3. test tokens for anvil accounts 1, 2, 4 (stakers) and 3 (verifier): faucet + approve"
for who in $STAKERS; do
  send_from "$who" "$TOKEN" "faucet()"
  send_from "$who" "$TOKEN" "approve(address,uint256)" "$LASTCALL" "$(tok 1000)"
done
send_from "$WATCHER" "$TOKEN" "faucet()"
say "1,000 tokens each; account 5 ($CAMERA) is left without tokens for the on-camera faucet"

# ------------------------------------------------------------------ B. settled
step "B. settled: the server's opener opens a Backers market from live Centaur data"
start_server "B" OPENER_INTERVAL_MIN=1440 PROPOSER_INTERVAL_MIN=0.05 REASON_WATCH_INTERVAL_MIN=1440 \
  CHAIN_POLL_SEC=1 MAX_OPEN_PER_RUN=1 MAX_REASON_OPEN_PER_RUN=0
wait_until 240 "the opener to open a market" count_ge 1
B=0
sleep 3 # estimate tx
say "$(grep -m1 "opener: market $B " "$DEMO/server.log" | sed 's/.*opener: //')"
stake_all "$B" "60 15" "20 45" "35 25"
say "warping past closesAt; the server's proposer reads Centaur fresh and proposes"
warp_to "$(field "$B" 5)"
wait_until 180 "the proposer to propose market $B" status_not "$B" 0
OUT_B="$(field "$B" 10)"
say "market $B proposed ${OUTCOME_NAMES[$OUT_B]} (window ${WINDOW}s)"
sleep 3 # let the API index the Proposed event
warp_to "$(field "$B" 12)"
send_from "$WATCHER" "$LASTCALL" "settle(uint256)" "$B"
for who in $STAKERS; do
  if [ "$OUT_B" = 3 ]; then
    send_from "$who" "$LASTCALL" "refund(uint256)" "$B" 2>/dev/null && say "refund: $who" || true
  else
    send_from "$who" "$LASTCALL" "claim(uint256)" "$B" 2>/dev/null && say "claimed: $who" || true
  fi
done
say "market $B: ${STATUS_NAMES[$(field "$B" 9)]}, outcome ${OUTCOME_NAMES[$OUT_B]}"
THESIS_B="$(field "$B" 1)"
stop_server

# ------------------------------------------------------------------ C. reversed
step "C. reversed: a Reason market, a wrong proposal, the verifier challenges, the server upholds"
N0="$(count)"
start_server "C" OPENER_INTERVAL_MIN=1440 PROPOSER_INTERVAL_MIN=1440 REASON_WATCH_INTERVAL_MIN=1440 \
  CHAIN_POLL_SEC=1 MAX_OPEN_PER_RUN=0 MAX_REASON_OPEN_PER_RUN=1
C="$N0"
i=0
# Stop waiting as soon as the opener says it has no Reason candidate (replay-gated).
while [ "$(count)" -le "$N0" ] && [ "$i" -lt 180 ]; do
  grep -qE "opener: (no Reason markets|no thesis eligible for a Reason market)" "$DEMO/server.log" && sleep 2 && [ "$(count)" -le "$N0" ] && break
  sleep 1
  i=$((i + 1))
done
if [ "$(count)" -gt "$N0" ]; then
  sleep 3 # estimate tx
  say "$(grep -m1 "opener: Reason market $C " "$DEMO/server.log" | sed 's/.*opener: //')"
else
  NOW="$(cast block latest --field timestamp --rpc-url "$RPC")"
  send_as OPENER "$LASTCALL" "openMarket(uint64,uint8,uint32,uint32,uint64)" "$THESIS_B" 1 0 0 "$((NOW + 600))"
  say "no Reason candidate from the opener; opened Reason market $C on thesis $THESIS_B as the opener role"
fi
THESIS_C="$(field "$C" 1)"
stake_all "$C" "30 40" "25 10" "15 30"
CLOSES_C="$(field "$C" 5)"
warp_to "$CLOSES_C"
HEAD_NUM="$(cast block latest --field number --rpc-url "$RPC")"
HEAD_TS="$(cast block latest --field timestamp --rpc-url "$RPC")"
# The wrong answer: claims the thesis was proven wrong (YES) though Centaur still lists it as
# active. Written where the server stores answers, so the answer file hashes to what is proposed.
python3 - "$C" "$THESIS_C" "$LASTCALL" "$HEAD_NUM" "$HEAD_TS" "$CLOSES_C" "$DATA/answers/$C.json" <<'PY'
import datetime, json, os, sys
mid, thesis, lc, num, ts, closes, out = sys.argv[1:]
iso = lambda s: datetime.datetime.fromtimestamp(int(s), datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
a = {"kind": "reason", "marketId": int(mid), "thesisId": int(thesis), "chainId": 31337, "lastCall": lc,
     "readAt": iso(ts), "readBlock": {"number": int(num), "timestamp": int(ts), "time": iso(ts)}, "closesAt": iso(closes),
     "thesis": {"id": int(thesis), "status": "invalidated", "end": {"kind": "invalidated"}}, "mergedInto": None, "outcome": "yes"}
os.makedirs(os.path.dirname(out), exist_ok=True)
open(out, "w").write(json.dumps(a, indent=2) + "\n")
PY
HASH_C="$(cast keccak "0x$(python3 -c 'import sys; print(open(sys.argv[1],"rb").read().hex())' "$DATA/answers/$C.json")")"
send_as PROPOSER "$LASTCALL" "propose(uint256,uint8,bytes32,string)" "$C" 1 "$HASH_C" "$SITE/api/markets/$C/answer"
say "market $C: proposed YES (thesis $THESIS_C proven wrong) as the proposer role; Centaur says otherwise"
sleep 3
say "verifier (anvil account 3 $WATCHER): check --challenge"
VERIFIER_PRIVATE_KEY="$(python3 -c '
import re,sys
t=open(sys.argv[1]).read()
print(re.search(r"Private Keys.*?\(3\) (0x[0-9a-fA-F]{64})", t, re.S).group(1))' "$DEMO/anvil.log")"
export VERIFIER_PRIVATE_KEY
set +e
"${VERIFY[@]}" check --challenge --rpc "$RPC" --deployment "$DEMO_DEPLOY" --api "$API" \
  --env-file "$ROOT/server/.env.local" >"$DEMO/verifier.log" 2>&1
VCODE=$?
set -e
unset VERIFIER_PRIVATE_KEY
sed 's/^/  verifier: /' "$DEMO/verifier.log"
[ "$(field "$C" 9)" != 1 ] || die "verifier did not challenge market $C (exit $VCODE); see .demo/verifier.log"
wait_until 60 "the responder to answer the challenge on market $C" status_is "$C" 4
say "market $C: ${STATUS_NAMES[$(field "$C" 9)]}, challenger $(field "$C" 13)"
# the responder logs after the receipt; give it a moment before the restart
i=0
until grep -q "responder: market $C " "$DEMO/server.log" || [ "$i" -ge 20 ]; do
  sleep 0.5
  i=$((i + 1))
done
grep "responder: market $C" "$DEMO/server.log" | sed 's/^/  server: /' || true
stop_server

# ------------------------------------------------------------------ A. open
step "A. open: the server restarts for good (jobs on) and opens two markets from live theses"
N1="$(count)"
start_server "final" OPENER_INTERVAL_MIN=1440 PROPOSER_INTERVAL_MIN=5 REASON_WATCH_INTERVAL_MIN=10 \
  CHAIN_POLL_SEC=5 MAX_OPEN_PER_RUN=2 MAX_REASON_OPEN_PER_RUN=0
wait_until 240 "the opener to open two markets" count_ge "$((N1 + 2))"
A1="$N1"
A2="$((N1 + 1))"
sleep 4 # estimate txs
grep -E "opener: market ($A1|$A2) " "$DEMO/server.log" | sed 's/.*opener: /  /' || true
stake_all "$A1" "40 20" "15 35" "25 10"
stake_all "$A2" "10 30" "45 15" "20 20"

# ------------------------------------------------------------------ report
sleep 3
for id in $(seq 0 $(($(count) - 1))); do
  printf '  market %s: %s\n' "$id" "${STATUS_NAMES[$(field "$id" 9)]}"
done
cat >"$DEMO/summary.env" <<EOF
OPEN_A="$A1 $A2"
SETTLED_B=$B
REVERSED_C=$C
LASTCALL=$LASTCALL
TOKEN=$TOKEN
EOF

cat <<EOF

Last Call demo is RUNNING (stop with: make demo-stop; logs in .demo/)

Open in the browser
  landing            $SITE/
  markets (A open)   $SITE/app/
  A open             $SITE/app/#/market?id=$A1   and   $SITE/app/#/market?id=$A2
  B settled          $SITE/app/#/market?id=$B   (Results: $SITE/app/#/results; press "Check the answer")
  C reversed         $SITE/app/#/market?id=$C   (wrong proposal caught by the verifier, refunding)
  How it settles     $SITE/app/#/rules
  wallet / faucet    $SITE/app/#/wallet

MetaMask (stake live on camera)
  Add network:  name "Anvil local", RPC http://127.0.0.1:$ANVIL_PORT, chain id 31337, currency ETH
  Import account: anvil's PUBLIC test account #5 ($CAMERA)
    private key 0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba
    (anvil's well-known test key; never use it on a real network)
  Then: Wallet page -> get 1,000 test tokens -> open market $A1 -> stake.
  After a re-run of make demo, reset the account in MetaMask (Settings > Advanced > Clear activity)
  so its nonce matches the fresh chain.
EOF
