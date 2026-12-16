# Local demo

`make demo` prepares a local Last Call where every market state can be shown by clicking in a
browser. It leaves everything running; `make demo-stop` stops it.

It needs Foundry, Node 22+, python3, `contracts/.env` and `.env.addresses` (role wallets, used
only by the deploy script; on anvil the roles are impersonated) and `server/.env.local` with a
Centaur API key. No key from those files is printed.

## What runs

| Piece | Where | Notes |
| --- | --- | --- |
| Site | http://localhost:8080 | `scripts/serve.mjs`: landing at `/`, dashboard build at `/app/`, `/api` proxied |
| API server | http://127.0.0.1:8787 | live Centaur key, jobs on (proposer every 5 min, challenge responder on every chain poll) |
| Chain | http://127.0.0.1:8545 | anvil, chain id 31337, a block every 2 s, challenge window 120 s |

PIDs are in `.demo/pids`, logs in `.demo/*.log`. The demo has its own data dir (`.demo/data`) and
its own copy of the deployment (`.demo/deployment.json`); `contracts/deployments/31337.json` is
left as it was. Every run starts from a fresh chain, so the market ids are the same each time.

## The states

Market ids on a fresh run:

| Id | State | How it got there |
| --- | --- | --- |
| 0 | **Settled** (B) | The server's opener opened it from live Centaur data. Anvil test accounts 1, 2 and 4 staked both sides. The chain was warped past `closesAt`; the server's proposer read Centaur fresh and proposed; the 120 s window passed with no challenge; the market settled and the winners claimed. It shows on Results with its share card, and "Check the answer" on its page reads **Match**. |
| 1 | **Refunding, challenge upheld** (C) | A Reason market (the opener role, impersonated, because the replay has no usable Reason rate right now; the script uses the server's own Reason opener when it does). Three accounts staked. After close, a **wrong** result was proposed as the proposer role: "proven wrong" for a thesis Centaur still lists as active, with an answer file that hashes correctly. The verifier CLI (`verifier/`, signing as anvil account 3) read Centaur on its own, disagreed and challenged. The server's responder re-read Centaur, found the proposal wrong and upheld the challenge: every stake refunds, and the challenger gets the bond back. The page shows the proposed result and the challenger. |
| 2, 3 | **Open** (A) | Opened by the server's opener from live theses after the other two were done. Three accounts staked both sides, so the pool bars are real. The agent's estimate comes from the server. |

The warps move the chain clock about a week ahead of the wall clock, so dates on the pages
("staking closed 23 Dec") are chain time.

## Pages to open

- Landing: http://localhost:8080/
- Markets (the open ones): http://localhost:8080/app/
- Settled: http://localhost:8080/app/#/market?id=0, and Results: http://localhost:8080/app/#/results
- Challenge upheld: http://localhost:8080/app/#/market?id=1
- Open: http://localhost:8080/app/#/market?id=2 and http://localhost:8080/app/#/market?id=3
- How it settles: http://localhost:8080/app/#/rules
- Wallet and faucet: http://localhost:8080/app/#/wallet

## Staking live with MetaMask

1. Add a network: name `Anvil local`, RPC `http://127.0.0.1:8545`, chain id `31337`, currency `ETH`.
2. Import anvil's public test account 5 (`0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc`), private key
   `0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba`. This key is part of
   anvil's default test mnemonic and is public; never send anything of value to it.
3. In the dashboard: Connect wallet, Wallet page, get 1,000 test tokens, open market 2, stake (up
   to 100 per wallet).

The script never touches account 5, so the faucet works on camera. After a re-run of `make demo`
the chain is new: clear the account's activity in MetaMask (Settings, Advanced) so its nonce
starts from zero again.

## Re-running

`make demo` is idempotent: it stops the previous demo by its PIDs, then rebuilds everything
(about four minutes, most of it Centaur reads and the server restarts between states). If a
port is taken by something else, it stops and says which one.
