#!/usr/bin/env bash
# Deploy LastCall + TestToken.
#
#   script/deploy.sh local          start anvil on :8545 if needed, fund roles, deploy (idempotent)
#   script/deploy.sh base-sepolia   deploy to Base Sepolia (84532); the deployer must hold ETH there
#
# Keys come from contracts/.env (see script/new-wallets.py). They are never printed.
# FORCE=1 redeploys even if deployments/<chainId>.json already points at live code.
set -euo pipefail
cd "$(dirname "$0")/.."

NETWORK="${1:-local}"

[ -f .env ] || { echo "contracts/.env missing: run make wallets" >&2; exit 1; }
[ -f .env.addresses ] || { echo "contracts/.env.addresses missing: run make wallets" >&2; exit 1; }

load_env() {
  local line key val
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in ''|\#*) continue ;; esac
    key="${line%%=*}"; val="${line#*=}"
    export "$key=$val"
  done < "$1"
}
load_env .env
load_env .env.addresses

case "$NETWORK" in
  local)
    RPC_URL="${RPC_URL:-http://127.0.0.1:8545}"
    CHAIN_ID=31337
    export CHALLENGE_WINDOW="${CHALLENGE_WINDOW:-120}"
    ;;
  base-sepolia)
    RPC_URL="${RPC_URL:-https://sepolia.base.org}"
    CHAIN_ID=84532
    export CHALLENGE_WINDOW="${CHALLENGE_WINDOW:-7200}"
    ;;
  *) echo "usage: $0 local|base-sepolia" >&2; exit 1 ;;
esac

rpc_up() { cast chain-id --rpc-url "$RPC_URL" >/dev/null 2>&1; }

if [ "$NETWORK" = local ] && ! rpc_up; then
  mkdir -p cache
  echo "starting anvil on :8545 (log: contracts/cache/anvil.log)"
  nohup anvil --port 8545 --chain-id 31337 > cache/anvil.log 2>&1 &
  echo $! > cache/anvil.pid
  for _ in $(seq 1 50); do rpc_up && break; sleep 0.2; done
fi
rpc_up || { echo "RPC $RPC_URL not reachable" >&2; exit 1; }

got_chain="$(cast chain-id --rpc-url "$RPC_URL")"
[ "$got_chain" = "$CHAIN_ID" ] || { echo "RPC chain id $got_chain, expected $CHAIN_ID" >&2; exit 1; }

DEPLOYMENT="deployments/$CHAIN_ID.json"
if [ -f "$DEPLOYMENT" ] && [ "${FORCE:-0}" != 1 ]; then
  existing="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["lastCall"])' "$DEPLOYMENT")"
  if [ "$(cast code "$existing" --rpc-url "$RPC_URL")" != "0x" ]; then
    echo "already deployed: LastCall $existing on chain $CHAIN_ID (FORCE=1 to redeploy)"
    exit 0
  fi
  echo "$DEPLOYMENT points at $existing but there is no code there; redeploying"
fi

if [ "$NETWORK" = local ]; then
  # anvil's first default account is unlocked; send from it without a key.
  FUNDER=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
  for role in DEPLOYER OPENER AGENT PROPOSER; do
    addr="${!role}"
    bal="$(cast balance "$addr" --rpc-url "$RPC_URL")"
    if python3 -c 'import sys; sys.exit(0 if int(sys.argv[1]) < 10**19 else 1)' "$bal"; then
      cast send --unlocked --from "$FUNDER" "$addr" --value 100ether --rpc-url "$RPC_URL" >/dev/null
      echo "funded $role $addr with 100 ETH"
    fi
  done
else
  bal="$(cast balance "$DEPLOYER" --rpc-url "$RPC_URL")"
  [ "$bal" != 0 ] || { echo "deployer $DEPLOYER has no ETH on chain $CHAIN_ID" >&2; exit 1; }
fi

echo "deploying to chain $CHAIN_ID, challenge window ${CHALLENGE_WINDOW}s"
forge script script/Deploy.s.sol:Deploy \
  --rpc-url "$RPC_URL" --broadcast --slow \
  --private-key "$DEPLOYER_PRIVATE_KEY" --sender "$DEPLOYER" 2>&1 \
  | grep -E "chainId|TestToken|LastCall|challenge window|wrote|Error|error|ONCHAIN" || true

[ -f "$DEPLOYMENT" ] || { echo "deploy failed: $DEPLOYMENT not written" >&2; exit 1; }
lc="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["lastCall"])' "$DEPLOYMENT")"
[ "$(cast code "$lc" --rpc-url "$RPC_URL")" != "0x" ] || { echo "no code at $lc" >&2; exit 1; }
for fn in opener agent proposer owner; do
  echo "$fn: $(cast call "$lc" "$fn()(address)" --rpc-url "$RPC_URL")"
done
echo "CHALLENGE_WINDOW: $(cast call "$lc" "CHALLENGE_WINDOW()(uint64)" --rpc-url "$RPC_URL")"
cat "$DEPLOYMENT"; echo
