#!/usr/bin/env bash
# Deploy Last Call to Base Sepolia (chain 84532) with a 2 hour challenge window.
#
#   scripts/deploy-base-sepolia.sh          check balances, simulate, deploy if the deployer is funded
#   scripts/deploy-base-sepolia.sh --check  balances and simulation only, never broadcasts
#
# Keys come from contracts/.env and addresses from contracts/.env.addresses (make -C contracts wallets).
# No key is printed. The simulation runs the real deploy script against the live chain without
# broadcasting, so the gas estimate uses the current Base Sepolia gas price.
# Output: contracts/deployments/84532.json (written by contracts/script/deploy.sh).
set -euo pipefail
# shellcheck source=scripts/lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"

RPC="${BASE_SEPOLIA_RPC_URL:-https://sepolia.base.org}"
CHAIN_ID=84532
WINDOW=7200
CHECK_ONLY=0
[ "${1:-}" = "--check" ] && CHECK_ONLY=1

need forge cast python3
C="$ROOT/contracts"
[ -f "$C/.env" ] || die "contracts/.env missing: make -C contracts wallets"
[ -f "$C/.env.addresses" ] || die "contracts/.env.addresses missing: make -C contracts wallets"

addr() { env_get "$C/.env.addresses" "$1" || die "$1 missing in contracts/.env.addresses"; }
DEPLOYER="$(addr DEPLOYER)"
OPENER="$(addr OPENER)"
AGENT="$(addr AGENT)"
PROPOSER="$(addr PROPOSER)"
OWNER="$(addr OWNER)"

got="$(cast chain-id --rpc-url "$RPC" 2>/dev/null)" || die "RPC $RPC not reachable"
[ "$got" = "$CHAIN_ID" ] || die "RPC $RPC reports chain $got, expected $CHAIN_ID"

eth() { python3 -c 'import sys; print("%.6f" % (int(sys.argv[1]) / 1e18))' "$1"; }

say "Base Sepolia ($CHAIN_ID) via $RPC"
for role in DEPLOYER OPENER AGENT PROPOSER; do
  a="$(addr "$role")"
  say "  $(printf '%-9s' "$role") $a  $(eth "$(cast balance "$a" --rpc-url "$RPC")") ETH"
done

say ""
say "simulating the deploy (no broadcast)..."
SIM="$(cd "$C" && OPENER="$OPENER" AGENT="$AGENT" PROPOSER="$PROPOSER" OWNER="$OWNER" CHALLENGE_WINDOW="$WINDOW" \
  forge script script/Deploy.s.sol:Deploy --rpc-url "$RPC" --sender "$DEPLOYER" 2>&1)" ||
  {
    printf '%s\n' "$SIM" | tail -20
    die "simulation failed"
  }
GAS="$(printf '%s\n' "$SIM" | sed -n 's/.*Estimated total gas used for script: *\([0-9]*\).*/\1/p' | head -1)"
NEED_ETH="$(printf '%s\n' "$SIM" | sed -n 's/.*Estimated amount required: *\([0-9.]*\) *ETH.*/\1/p' | head -1)"
PRICE="$(printf '%s\n' "$SIM" | sed -n -e 's/.*Estimated gas price: *\([0-9.]*\) *gwei.*/\1/p' -e 's/.*Estimated max fee per gas: *\([0-9.]*\) *gwei.*/\1/p' | head -1)"
if [ -z "$GAS" ] || [ -z "$NEED_ETH" ]; then
  # If forge printed no estimate block, fall back to the current gas price and a fixed gas ceiling.
  warn "forge printed no gas estimate; estimating from eth_gasPrice and a 6,000,000 gas ceiling"
  GAS=6000000
  P_WEI="$(cast gas-price --rpc-url "$RPC")"
  NEED_ETH="$(python3 -c 'import sys; print("%.9f" % (int(sys.argv[1]) * int(sys.argv[2]) / 1e18))' "$GAS" "$P_WEI")"
  PRICE="$(python3 -c 'import sys; print(int(sys.argv[1]) / 1e9)' "$P_WEI")"
fi
# Ask for 2x the estimate: the gas price moves and the roles need gas for their first calls.
NEED_WEI="$(python3 -c 'import sys; from decimal import Decimal; print(int(Decimal(sys.argv[1]) * 2 * 10**18))' "$NEED_ETH")"
say "  estimated gas      $GAS at ${PRICE:-?} gwei"
say "  estimated cost     $NEED_ETH ETH (asking for 2x: $(eth "$NEED_WEI") ETH)"

BAL="$(cast balance "$DEPLOYER" --rpc-url "$RPC")"
if python3 -c 'import sys; sys.exit(0 if int(sys.argv[1]) >= int(sys.argv[2]) else 1)' "$BAL" "$NEED_WEI"; then
  say "  deployer funded    yes ($(eth "$BAL") ETH)"
else
  say ""
  say "NOT FUNDED. Send at least $(eth "$NEED_WEI") Base Sepolia ETH to the deployer:"
  say "  $DEPLOYER"
  say "The opener, agent and proposer each need a little ETH for gas too (0.005 ETH each is plenty)."
  say "Make sure the faucet sends on Base Sepolia (84532), not Ethereum Sepolia."
  exit 2
fi

if [ "$CHECK_ONLY" = 1 ]; then
  say "--check: not broadcasting"
  exit 0
fi

say ""
RPC_URL="$RPC" CHALLENGE_WINDOW="$WINDOW" "$C/script/deploy.sh" base-sepolia
[ -f "$C/deployments/$CHAIN_ID.json" ] || die "contracts/deployments/$CHAIN_ID.json was not written"
say ""
say "Deployed. Run the server against it with:"
say "  CHAIN_ID=$CHAIN_ID RPC_URL=$RPC npm --prefix server run dev"
