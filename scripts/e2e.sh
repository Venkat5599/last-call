#!/usr/bin/env bash
# End-to-end check of Last Call on a throwaway local chain.
#
# Runs on its own ports (anvil 8645, API 8887) and its own data dir (.e2e/), so it does not
# disturb `make dev`. Every step prints PASS, FAIL or SKIP (with the reason). A step that
# cannot run yet is skipped, never counted as a pass. Exit code is 1 if any step failed.
#
# Needs: Foundry, Node 22+, python3, curl, contracts/.env (role keys), and for the full path
# server/.env.local with CENTAUR_API_KEY. No key is ever printed.
set -euo pipefail
# shellcheck source=scripts/lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"

ANVIL_PORT="${E2E_ANVIL_PORT:-8645}"
API_PORT="${E2E_API_PORT:-8887}"
RPC="http://127.0.0.1:$ANVIL_PORT"
API="http://127.0.0.1:$API_PORT"
WORK="$ROOT/.e2e"
CHALLENGE_WINDOW_E2E=120
# anvil default accounts 1 and 2 (public test accounts, unlocked on anvil)
ALICE=0x70997970C51812dc3A010C7d01b50e0d17dc79C8
BOB=0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC
# stakes in whole tokens: both wallets on both sides, so either outcome pays someone
A_YES=40 A_NO=10 B_YES=20 B_NO=45

PASSES=0 FAILS=0 SKIPS=0
pass() { PASSES=$((PASSES + 1)); printf 'PASS  %-28s %s\n' "$1" "${2:-}"; }
fail() { FAILS=$((FAILS + 1)); printf 'FAIL  %-28s %s\n' "$1" "${2:-}"; }
skip() { SKIPS=$((SKIPS + 1)); printf 'SKIP  %-28s %s\n' "$1" "${2:-}"; }
finish() {
  say ""
  say "e2e: $PASSES passed, $FAILS failed, $SKIPS skipped"
  [ "$FAILS" = 0 ]
}

need anvil cast forge node python3 curl

rm -rf "$WORK"
mkdir -p "$WORK/data"

PIDS=""
DEPLOY_FILE="$ROOT/contracts/deployments/31337.json"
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

tok() { python3 -c 'import sys; print(int(sys.argv[1]) * 10**18)' "$1"; }
first() { awk '{print $1}'; }
bal() { cast call "$TOKEN" "balanceOf(address)(uint256)" "$1" --rpc-url "$RPC" | first; }
# Market fields by position (the struct is all static types, so it decodes flat).
MARKET_SIG="markets(uint256)(uint64,uint8,uint32,uint32,uint64,uint16,uint256,uint256,uint8,uint8,bytes32,uint64,address)"
market_field() { cast call "$LASTCALL" "$MARKET_SIG" "$MID" --rpc-url "$RPC" | sed -n "${1}p" | first; }
# Send as a role address from contracts/.env.addresses. On anvil the address is impersonated,
# so no private key is read, passed on a command line or printed.
send_as() {
  local role="$1"
  shift
  local from
  from="$(env_get "$ROOT/contracts/.env.addresses" "$role")" || return 1
  cast rpc anvil_impersonateAccount "$from" --rpc-url "$RPC" >/dev/null
  cast send --unlocked --from "$from" "$@" --rpc-url "$RPC" >/dev/null
}
send_from() {
  local who="$1"
  shift
  cast send --unlocked --from "$who" "$@" --rpc-url "$RPC" >/dev/null
}

say "Last Call end-to-end check (anvil :$ANVIL_PORT, API :$API_PORT, data .e2e/)"
say ""

# ---------------------------------------------------------------- 1. chain
if [ ! -f "$ROOT/contracts/.env" ]; then
  skip "contract keys" "contracts/.env missing (make -C contracts wallets)"
  finish
  exit $?
fi
if port_busy "$ANVIL_PORT"; then
  fail "start anvil" "port $ANVIL_PORT is in use; set E2E_ANVIL_PORT"
  finish
  exit $?
fi
anvil --port "$ANVIL_PORT" --chain-id 31337 >"$WORK/anvil.log" 2>&1 &
PIDS="$PIDS $!"
if wait_rpc "$RPC" 15; then pass "start anvil" "$RPC"; else
  fail "start anvil" "see .e2e/anvil.log"
  finish
  exit $?
fi

# ---------------------------------------------------------------- 2. deploy
# deploy.sh writes contracts/deployments/31337.json; keep the original and restore it on exit.
if [ -f "$DEPLOY_FILE" ]; then
  DEPLOY_BACKUP="$WORK/31337.json.orig"
  cp "$DEPLOY_FILE" "$DEPLOY_BACKUP"
fi
if RPC_URL="$RPC" FORCE=1 CHALLENGE_WINDOW="$CHALLENGE_WINDOW_E2E" "$ROOT/contracts/script/deploy.sh" local >"$WORK/deploy.log" 2>&1 &&
  [ -f "$DEPLOY_FILE" ]; then
  cp "$DEPLOY_FILE" "$WORK/deployment.json"
  if [ -n "$DEPLOY_BACKUP" ]; then cp "$DEPLOY_BACKUP" "$DEPLOY_FILE"; fi
  LASTCALL="$(json_get "$WORK/deployment.json" lastCall)"
  TOKEN="$(json_get "$WORK/deployment.json" token)"
  if [ "$(cast code "$LASTCALL" --rpc-url "$RPC")" != "0x" ]; then
    pass "deploy contracts" "LastCall $LASTCALL"
  else
    fail "deploy contracts" "no code at $LASTCALL"
    finish
    exit $?
  fi
else
  fail "deploy contracts" "see .e2e/deploy.log"
  finish
  exit $?
fi
WINDOW="$(cast call "$LASTCALL" "CHALLENGE_WINDOW()(uint64)" --rpc-url "$RPC" | first)"

# ---------------------------------------------------------------- 3. server
CENTAUR_KEY="$(env_get "$ROOT/server/.env.local" CENTAUR_API_KEY 2>/dev/null || env_get "$ROOT/server/.env" CENTAUR_API_KEY 2>/dev/null || true)"
SERVER_UP=0
if ! entry="$(server_entry)"; then
  skip "start server" "server/src/main.ts not built yet"
elif [ -z "$CENTAUR_KEY" ]; then
  skip "start server" "no CENTAUR_API_KEY in server/.env.local"
elif ! ensure_node_modules "$ROOT/server"; then
  fail "start server" "npm ci failed in server/"
elif port_busy "$API_PORT"; then
  fail "start server" "port $API_PORT is in use; set E2E_API_PORT"
else
  [ -f "$ROOT/server/data/replay.json" ] && cp "$ROOT/server/data/replay.json" "$WORK/data/replay.json"
  (
    cd "$ROOT/server"
    PORT="$API_PORT" RPC_URL="$RPC" CHAIN_ID=31337 DEPLOYMENT_FILE="$WORK/deployment.json" \
      DATA_DIR="$WORK/data" PUBLIC_BASE_URL="$API" JOBS=on \
      PROPOSER_INTERVAL_MIN=0.05 OPENER_INTERVAL_MIN=1440 CHAIN_POLL_SEC=1 MAX_OPEN_PER_RUN=1 \
      exec npx tsx "$entry"
  ) >"$WORK/server.log" 2>&1 &
  PIDS="$PIDS $!"
  health=""
  i=0
  while [ "$i" -lt 120 ]; do
    health="$(curl -fsS --max-time 2 "$API/api/health" 2>/dev/null || true)"
    if [ -n "$health" ] && printf '%s' "$health" | python3 -c 'import json,sys; sys.exit(0 if json.load(sys.stdin).get("ok") is True else 1)' 2>/dev/null; then
      break
    fi
    health=""
    sleep 0.5
    i=$((i + 1))
  done
  if [ -z "$health" ]; then
    fail "server /api/health ok" "no ok within 60s; see .e2e/server.log"
  elif printf '%s' "$health" | python3 -c 'import json,sys; d=json.load(sys.stdin); sys.exit(0 if str(d.get("lastCall","")).lower()==sys.argv[1].lower() else 1)' "$LASTCALL"; then
    SERVER_UP=1
    pass "server /api/health ok" "$(printf '%s' "$health" | python3 -c 'import json,sys; d=json.load(sys.stdin); print("chainId", d.get("chainId"), "centaur", d.get("centaur"))')"
  else
    fail "server /api/health ok" "health reports a different lastCall"
  fi
fi

# ---------------------------------------------------------------- 4-5. the server's opener opens a market
# The server's own opener runs once, 2 s after start (MAX_OPEN_PER_RUN=1): it reads live theses,
# picks one with N >= 6 holders, takes (K, W) from the replay's fixed-K table (usable, 30-70%,
# shortest window) and opens the market on chain, then the estimate agent posts its estimate.
HAVE_THESIS=0
MID=0
if [ "$SERVER_UP" = 1 ]; then
  i=0
  while [ "$i" -lt 120 ] && [ "$(cast call "$LASTCALL" "marketCount()(uint256)" --rpc-url "$RPC" | first)" = 0 ]; do
    sleep 1
    i=$((i + 1))
  done
  if [ "$(cast call "$LASTCALL" "marketCount()(uint256)" --rpc-url "$RPC" | first)" != 0 ] && [ -f "$WORK/data/markets/0.json" ]; then
    HAVE_THESIS=1
    PICK="$(python3 -c '
import json,sys
m=json.load(open(sys.argv[1]))
w=m["windowHours"]; wl="%g days" % (w/24) if w>=48 else "%d hours" % w
print("market %d: thesis %d, K=%d of N=%d within %s, base rate %s%% (n=%s)" % (m["marketId"], m["thesisId"], m["threshold"], len(m["openingHolders"]), wl, m["baseRate"]["pct"], m["baseRate"]["sample"]))
' "$WORK/data/markets/0.json")"
    pass "server opener opened" "$PICK (after ${i}s)"
    if [ "$(market_field 6)" != 0 ]; then
      pass "agent estimate posted" "estimate $(market_field 6) bps"
    else
      i=0
      while [ "$i" -lt 30 ] && [ "$(market_field 6)" = 0 ]; do sleep 1; i=$((i + 1)); done
      if [ "$(market_field 6)" != 0 ]; then pass "agent estimate posted" "estimate $(market_field 6) bps"; else fail "agent estimate posted" "no estimate; see .e2e/server.log"; fi
    fi
  else
    fail "server opener opened" "no market within 120s; see .e2e/server.log ($(grep -m1 'opener:' "$WORK/server.log" || true))"
  fi
else
  skip "server opener opened" "server not running (see step 3)"
fi
if [ "$HAVE_THESIS" = 0 ]; then
  # Contract-only fallback so staking and payout are still exercised. Thesis 0 is not real.
  NOW="$(cast block latest --field timestamp --rpc-url "$RPC")"
  MID="$(cast call "$LASTCALL" "marketCount()(uint256)" --rpc-url "$RPC" | first)"
  if send_as OPENER "$LASTCALL" "openMarket(uint64,uint8,uint32,uint32,uint64)" 0 0 6 1 "$((NOW + 7 * 86400))"; then
    pass "open market (fallback, cast)" "market $MID: K=1 of N=6 within 7 days, thesis 0; contract path only"
  else
    fail "open market (fallback, cast)" "openMarket reverted"
    finish
    exit $?
  fi
fi
CLOSES_AT="$(market_field 5)"

# ---------------------------------------------------------------- 5b. Reason markets (kind 1)
# Cheap check, no extra Centaur reads: the opener follows the Reason replay in /api/replay. When no
# window is usable and in band (today's data), it must open no Reason market and say so in the log.
if [ "$SERVER_UP" = 1 ]; then
  RR="$(curl -fsS --max-time 5 "$API/api/replay" 2>/dev/null | python3 -c '
import json,sys
r=json.load(sys.stdin).get("reason")
if not r: print("missing"); sys.exit()
a=[x for x in r["rows"] if x["group"]=="all"]
print(("used" if r["used"] else "unused"), "; ".join("%dd %s/%s" % (x["windowDays"], x["yes"], x["sample"]) for x in a))
' 2>/dev/null || echo missing)"
  KINDS="$(python3 - "$WORK/data/markets" <<'PY'
import json,os,sys
d=sys.argv[1]
print(sum(1 for f in (os.listdir(d) if os.path.isdir(d) else []) if json.load(open(os.path.join(d,f))).get("kind")=="reason"))
PY
)"
  case "$RR" in
    missing) fail "reason replay followed" "/api/replay has no reason section" ;;
    unused*)
      if [ "$KINDS" = 0 ] && grep -q "no Reason markets" "$WORK/server.log"; then
        pass "reason replay followed" "no window in band (all theses: ${RR#unused }), opener opened 0 Reason markets"
      else
        fail "reason replay followed" "replay unused but $KINDS Reason market(s) opened or no log line"
      fi ;;
    used*) pass "reason replay followed" "replay in band (${RR#used }); $KINDS Reason market(s) opened (MAX_OPEN_PER_RUN covers Backers only)" ;;
  esac
else
  skip "reason replay followed" "server not running (see step 3)"
fi

# ---------------------------------------------------------------- 6. stakes
stake_ok=1
for who in "$ALICE" "$BOB"; do
  send_from "$who" "$TOKEN" "faucet()" || stake_ok=0
  send_from "$who" "$TOKEN" "approve(address,uint256)" "$LASTCALL" "$(tok 100)" || stake_ok=0
done
A0="$(bal "$ALICE")"
B0="$(bal "$BOB")"
send_from "$ALICE" "$LASTCALL" "stake(uint256,bool,uint256)" "$MID" true "$(tok "$A_YES")" || stake_ok=0
send_from "$ALICE" "$LASTCALL" "stake(uint256,bool,uint256)" "$MID" false "$(tok "$A_NO")" || stake_ok=0
send_from "$BOB" "$LASTCALL" "stake(uint256,bool,uint256)" "$MID" true "$(tok "$B_YES")" || stake_ok=0
send_from "$BOB" "$LASTCALL" "stake(uint256,bool,uint256)" "$MID" false "$(tok "$B_NO")" || stake_ok=0
YES_POOL="$(market_field 7)"
NO_POOL="$(market_field 8)"
if [ "$stake_ok" = 1 ] && [ "$YES_POOL" = "$(tok $((A_YES + B_YES)))" ] && [ "$NO_POOL" = "$(tok $((A_NO + B_NO)))" ]; then
  pass "faucet, approve, stake" "yes pool $((A_YES + B_YES)), no pool $((A_NO + B_NO)) (2 wallets, both sides)"
else
  fail "faucet, approve, stake" "pools yes=$YES_POOL no=$NO_POOL"
fi

# ---------------------------------------------------------------- 7. close
# Local chain only: warp block time past closesAt (days of chain time pass in one call).
TS0="$(cast block latest --field timestamp --rpc-url "$RPC")"
cast rpc evm_increaseTime "$((CLOSES_AT - TS0 + 1))" --rpc-url "$RPC" >/dev/null
cast rpc evm_mine --rpc-url "$RPC" >/dev/null
if send_from "$ALICE" "$LASTCALL" "stake(uint256,bool,uint256)" "$MID" true "$(tok 1)" 2>/dev/null; then
  fail "warp past closesAt" "stake still accepted after close"
else
  pass "warp past closesAt" "time warp of $(((CLOSES_AT - TS0 + 1) / 3600))h on the local chain; stake after close reverts"
fi

# ---------------------------------------------------------------- 8. propose
PROPOSED_BY=""
if [ "$SERVER_UP" = 1 ] && [ "$HAVE_THESIS" = 1 ]; then
  i=0
  while [ "$i" -lt 90 ] && [ "$(market_field 9)" = 0 ]; do
    sleep 1
    i=$((i + 1))
  done
  if [ "$(market_field 9)" != 0 ]; then
    PROPOSED_BY=server
    pass "server proposer proposed" "after ${i}s"
  else
    fail "server proposer proposed" "still Open after 90s; see .e2e/server.log"
  fi
else
  skip "server proposer proposed" "server not running (see step 3)"
fi
if [ -z "$PROPOSED_BY" ]; then
  # Contract-only fallback so the payout math is still exercised. Not a Centaur answer.
  printf '{"note":"e2e fallback proposal without the server; not a Centaur answer","marketId":%s,"outcome":"no"}' "$MID" >"$WORK/fallback-answer.json"
  FB_HASH="$(cast keccak "0x$(python3 -c 'import sys; print(open(sys.argv[1],"rb").read().hex())' "$WORK/fallback-answer.json")")"
  if send_as PROPOSER "$LASTCALL" "propose(uint256,uint8,bytes32,string)" "$MID" 2 "$FB_HASH" "file://fallback-answer.json"; then
    PROPOSED_BY=fallback
    pass "propose (fallback, cast)" "outcome No proposed directly as the proposer role; contract path only"
  else
    fail "propose (fallback, cast)" "propose reverted"
  fi
fi

OUTCOME="$(market_field 10)"
ANSWER_HASH="$(market_field 11)"
LOGS="$(cast logs --from-block 0 --address "$LASTCALL" "Proposed(uint256,uint8,bytes32,string,uint64)" --rpc-url "$RPC" 2>/dev/null || true)"
HASH_NO0X="$(printf '%s' "$ANSWER_HASH" | sed 's/^0x//' | tr 'A-F' 'a-f')"
if [ -n "$LOGS" ] && printf '%s' "$LOGS" | tr 'A-F' 'a-f' | grep -q "$HASH_NO0X"; then
  pass "Proposed event" "outcome $OUTCOME (1 yes, 2 no, 3 invalid), answerHash ${ANSWER_HASH:0:18}..."
else
  fail "Proposed event" "no Proposed log carrying the on-chain answerHash"
fi

# ---------------------------------------------------------------- 9. answer hash
if [ "$PROPOSED_BY" = server ]; then
  # The server's event index catches the Proposed event on its next chain poll; allow a few seconds.
  got_answer=0
  i=0
  while [ "$i" -lt 20 ]; do
    if curl -fsS --max-time 5 "$API/api/markets/$MID/answer" -o "$WORK/answer.json" 2>/dev/null; then
      got_answer=1
      break
    fi
    sleep 1
    i=$((i + 1))
  done
  if [ "$got_answer" = 1 ]; then
    GOT="$(cast keccak "0x$(python3 -c 'import sys; print(open(sys.argv[1],"rb").read().hex())' "$WORK/answer.json")")"
    ANS_OUT="$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); b=d.get("readBlock") or {}; print(d.get("outcome"), "closed", d.get("closed"), "of", len(d.get("holders") or []), "| read at block", b.get("number"), b.get("time"))' "$WORK/answer.json")"
    # S-02: the answer names its chain and contract and the head block at read time.
    CTX_OK="$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); b=d.get("readBlock") or {}; print("ok" if d.get("chainId")==31337 and str(d.get("lastCall","")).lower()==sys.argv[2].lower() and isinstance(b.get("number"),int) and isinstance(b.get("timestamp"),int) else "bad")' "$WORK/answer.json" "$LASTCALL")"
    if [ "$CTX_OK" != ok ]; then
      fail "answer keccak256 = chain" "answer lacks chainId 31337, lastCall $LASTCALL or readBlock"
    elif [ "$(printf '%s' "$GOT" | tr 'A-F' 'a-f')" = "$(printf '%s' "$ANSWER_HASH" | tr 'A-F' 'a-f')" ]; then
      pass "answer keccak256 = chain" "answer: $ANS_OUT"
    else
      fail "answer keccak256 = chain" "served $GOT, chain $ANSWER_HASH"
    fi
  else
    fail "answer keccak256 = chain" "GET /api/markets/$MID/answer failed"
  fi
else
  skip "answer keccak256 = chain" "no server proposal to check"
fi

# ---------------------------------------------------------------- 10. challenge window, claim
cast rpc evm_increaseTime "$((WINDOW + 1))" --rpc-url "$RPC" >/dev/null
cast rpc evm_mine --rpc-url "$RPC" >/dev/null
TS="$(cast block latest --field timestamp --rpc-url "$RPC")"
ENDS="$(market_field 12)"
if [ "$ENDS" != 0 ] && [ "$TS" -ge "$ENDS" ]; then
  pass "warp past challenge window" "${WINDOW}s window, now >= challengeEndsAt"
else
  fail "warp past challenge window" "block time $TS, challengeEndsAt $ENDS"
fi

EXPECT="$(python3 - "$OUTCOME" "$A_YES" "$A_NO" "$B_YES" "$B_NO" "$(cast call "$LASTCALL" "FEE_BPS()(uint256)" --rpc-url "$RPC" | first)" <<'PY'
import sys
o, ay, an, by, bn, fee_bps = (int(x) for x in sys.argv[1:])
E = 10**18
ay, an, by, bn = ay * E, an * E, by * E, bn * E
yes, no = ay + by, an + bn
if o == 3:  # Invalid: everyone gets their stake back
    print("refund", ay + an, by + bn); sys.exit()
win, lose, a, b = (yes, no, ay, by) if o == 1 else (no, yes, an, bn)
dist = lose - lose * fee_bps // 10000
a_share = a * dist // win          # Alice claims first: rounded down
b_share = dist - a_share           # Bob claims last: gets the remainder
print("claim", a + a_share, b + b_share)
PY
)"
MODE="$(printf '%s' "$EXPECT" | awk '{print $1}')"
EXP_A="$(printf '%s' "$EXPECT" | awk '{print $2}')"
EXP_B="$(printf '%s' "$EXPECT" | awk '{print $3}')"
A1="$(bal "$ALICE")"
B1="$(bal "$BOB")"
pay_ok=1
send_from "$ALICE" "$LASTCALL" "$MODE(uint256)" "$MID" || pay_ok=0
send_from "$BOB" "$LASTCALL" "$MODE(uint256)" "$MID" || pay_ok=0
A2="$(bal "$ALICE")"
B2="$(bal "$BOB")"
DA="$(python3 -c 'import sys; print(int(sys.argv[2]) - int(sys.argv[1]))' "$A1" "$A2")"
DB="$(python3 -c 'import sys; print(int(sys.argv[2]) - int(sys.argv[1]))' "$B1" "$B2")"
if [ "$pay_ok" = 1 ] && [ "$DA" = "$EXP_A" ] && [ "$DB" = "$EXP_B" ]; then
  pass "$MODE pays parimutuel math" "Alice +$(python3 -c 'import sys; print(int(sys.argv[1])/1e18)' "$DA"), Bob +$(python3 -c 'import sys; print(int(sys.argv[1])/1e18)' "$DB") tokens"
else
  fail "$MODE pays parimutuel math" "got $DA/$DB, expected $EXP_A/$EXP_B (tx ok=$pay_ok)"
fi
if send_from "$ALICE" "$LASTCALL" "$MODE(uint256)" "$MID" 2>/dev/null; then
  fail "second $MODE reverts" "paid twice"
else
  pass "second $MODE reverts" ""
fi
LEFT="$(bal "$LASTCALL")"
FEE_POOL="$(cast call "$LASTCALL" "feePool()(uint256)" --rpc-url "$RPC" | first)"
if [ "$LEFT" = "$FEE_POOL" ]; then
  pass "conservation" "contract holds exactly the fee pool ($(python3 -c 'import sys; print(int(sys.argv[1])/1e18)' "$FEE_POOL") tokens)"
else
  fail "conservation" "contract holds $LEFT, fee pool $FEE_POOL"
fi
# Starting balances, for the record: both wallets began with the 1,000 token faucet.
[ "$A0" = "$(tok 1000)" ] && [ "$B0" = "$(tok 1000)" ] || warn "unexpected starting balances"

finish
