# Last Call contracts

`LastCall.sol` runs the markets. `TestToken.sol` is the stake token. The interface is in `../docs/BUILD.md`.

## What the contract does

- The opener opens a market on a Centaur thesis. The agent posts an estimate of YES.
- Anyone stakes YES or NO until `closesAt`. Caps: 100 tokens per wallet per market (both sides together), 5,000 tokens per side.
- After close, the proposer posts the outcome and the hash of the answer it read. One proposal per market.
- For `CHALLENGE_WINDOW` seconds anyone can challenge by posting a 10 token bond.
  - Confirmed: the bond goes to the fee pool and the market settles as proposed.
  - Upheld: the market refunds everyone. The challenger gets the bond back plus up to 10 tokens from the fee pool.
- Winners get their stake back plus a share of (losing pool - 2% fee), pro rata. The fee goes to the fee pool, which pays challenger rewards.
- If nobody backed the winning side, or the outcome is Invalid, everyone gets their stake back.
- `claim` and `refund` settle a proposal whose window has passed. `settle` does the same without claiming.
- `pause` stops new markets, stakes and proposals, and lets anyone with a stake in an Open market take it back. Claims, refunds and challenges still work while paused.

Rounding: each share is rounded down and the last winner to claim gets what is left, so once every winner has claimed only the fee pool stays in the contract.

Trust: the proposer both proposes and answers challenges. A challenge forces a fresh public read; it does not remove that trust. If the proposer goes silent, funds do not stay locked: 7 days after `closesAt` with no proposal, or 7 days after `challengeEndsAt` with a challenge unanswered, anyone can call `expire` (or just `refund`) and every staker gets their stake back; a challenger gets the bond back. Audit notes are in `AUDIT.md`.

Market ids start at 0.

## TestToken

ERC20, 18 decimals, no owner and no admin mint. `faucet()` gives 1,000 tokens to the caller once every 24 hours. `nextFaucetAt(address)` says when the next claim is allowed. It has no value.

## Build and test

Needs Foundry (`~/.foundry/bin`). forge-std is vendored in `lib/`.

```sh
make build
make test     # unit tests, payout math, pause, reentrancy, timeouts, conservation and rounding fuzz
make gas      # gas report
make abi      # writes abi/LastCall.json and abi/TestToken.json
```

## Wallets

```sh
make wallets
```

Creates four wallets: deployer (also the owner), opener, agent and proposer. Private keys go to `.env` (mode 600). Addresses go to `.env.addresses`. Both are gitignored. The script refuses to overwrite an existing `.env`.

## Deploy locally

```sh
make deploy-local
```

This starts anvil on port 8545 if nothing is listening, funds the four wallets from anvil's first default account, deploys with a 120 second challenge window and writes `deployments/31337.json`. If that file already points at live code it does nothing; `FORCE=1 make deploy-local` redeploys. A fresh anvil has no contracts, so run it again after every anvil restart. The deployer starts at nonce 0 on a fresh chain, so the addresses come out the same each time.

`make anvil-stop` stops an anvil that the script started.

## Deploy to Base Sepolia

Chain id 84532, RPC `https://sepolia.base.org`. Send some Base Sepolia ETH to the deployer, opener, agent and proposer addresses in `.env.addresses` first. A plain "Sepolia" send usually lands on Ethereum Sepolia, which is a different chain.

```sh
make deploy-base-sepolia   # from contracts/
make deploy-sepolia        # from the repo root (checks the deployer balance first)
```

The challenge window defaults to 2 hours there. Set `CHALLENGE_WINDOW` (seconds) to change it. The result goes to `deployments/84532.json`.

### Current Base Sepolia deployment

Deployed from block 72412487 with a 7,200 second challenge window (`RESOLVE_TIMEOUT` 604,800 s).

| Contract | Address | Deploy tx |
|---|---|---|
| LastCall | [`0xCeA7187C110943EbFf9b84EaFDB4AeD674c688bC`](https://sepolia.basescan.org/address/0xCeA7187C110943EbFf9b84EaFDB4AeD674c688bC) | [`0x7d74bef5…3428b`](https://sepolia.basescan.org/tx/0x7d74bef513fa2da1f58766705c2886a8d071064405c74ef96e2460b6cb43428b) |
| TestToken | [`0x285EE57A2aB854F19085C1d246240a9F3C81FDbd`](https://sepolia.basescan.org/address/0x285EE57A2aB854F19085C1d246240a9F3C81FDbd) | [`0x77d2fa45…d5e98`](https://sepolia.basescan.org/tx/0x77d2fa4518fcaed6cca9bcd89f77631e3f666df95568a26a7dd1c338963d5e98) |

Source verified on Sourcify (`exact_match`) for both contracts:

```sh
ARGS=$(cast abi-encode "constructor(address,address,address,address,address,uint64)" \
  0x285EE57A2aB854F19085C1d246240a9F3C81FDbd 0xd01F7bB96Ae152E4c5eeDc244Bb10e94fb7A2171 \
  0xfF4C2c4dFB1c8F00b8b7Da0A5404f34Cc5246AF5 0x5314A42d92f0702f3e2Ca20fB805855c976DA59d \
  0xe441501f1789556412a4a4EfD2C7F9Bd5fb25C02 7200)
forge verify-contract --chain 84532 --verifier sourcify 0xCeA7187C110943EbFf9b84EaFDB4AeD674c688bC src/LastCall.sol:LastCall --constructor-args $ARGS
forge verify-contract --chain 84532 --verifier sourcify 0x285EE57A2aB854F19085C1d246240a9F3C81FDbd src/TestToken.sol:TestToken
```

Browse the verified source at `https://repo.sourcify.dev/84532/<address>`.

## Deploy script on its own

`script/Deploy.s.sol` reads `OPENER`, `AGENT`, `PROPOSER`, `OWNER` and `CHALLENGE_WINDOW` from the environment. Pass the deployer key with `--private-key`. It writes `deployments/<chainId>.json` only on a real broadcast:

```json
{ "chainId": 31337, "lastCall": "0x...", "token": "0x...", "opener": "0x...", "agent": "0x...", "proposer": "0x...", "owner": "0x...", "blockNumber": 4 }
```

`blockNumber` is the block just before the deploy, a safe start for event scans.
