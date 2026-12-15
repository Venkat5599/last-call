#!/usr/bin/env bash
# Export the ABIs the server and dashboard read.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p abi
forge inspect src/LastCall.sol:LastCall abi --json > abi/LastCall.json
forge inspect src/TestToken.sol:TestToken abi --json > abi/TestToken.json
echo "wrote abi/LastCall.json abi/TestToken.json"
