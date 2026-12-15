# Last Call

**Will a trader's call survive, and will their own backers stay? Stake on it. Centaur's record decides.**

Test tokens only. No real money at any stage.

## Live status

Checked on 16 Dec 2026. "Verified" means a command in this README was run and passed.

| Part | Built | Verified | Pending |
|---|---|---|---|
| Contracts (`contracts/`) | `LastCall.sol`, `TestToken.sol`, deploy script | `forge test` passes; deployed and exercised on local anvil by `make e2e` | Base Sepolia deploy: the deployer has no Base Sepolia ETH yet (`make deploy-sepolia-check` prints the address and amount) |
| Server (`server/`) | Centaur client, HTTP API, opener, estimate agent, proposer, challenge responder, replay | Unit tests pass; the 7 live Centaur checks pass with a key; `make e2e` saw the proposer propose from a fresh read and the served answer hash match the chain | Reason markets: the proposer can settle them, but the opener only opens Backers markets. No webhooks |
| Replay (`server/data/replay.json`) | 89 days, 54 theses | Published at `GET /api/replay` | **No (K, W) pair has a base rate in the 30-70% band, so the opener opens no markets on live data.** See [docs/RISKS.md](docs/RISKS.md) |
| Dashboard (`dashboard/`) | Markets, market detail, results, how it settles, wallet | Typecheck, tests and production build pass | Not checked against a public chain yet |
| Landing (`web/`) | Static page | Served by `make dev` and `make preview` | |
| End to end | `scripts/e2e.sh` | 14 passed, 0 failed, 0 skipped on a real live thesis | |
| CI | `.github/workflows/ci.yml` | Each job's commands pass locally | Not yet run on GitHub |
| Hosting | `scripts/serve.mjs` serves everything on one origin | `make preview` checked locally | No public host yet |

## Contents
- [The idea](#the-idea)
- [Two kinds of market](#two-kinds-of-market)
- [Why it needs Centaur](#why-it-needs-centaur)
- [How a market works](#how-a-market-works)
- [The demo moment](#the-demo-moment)
- [Limits anyone can check](#limits-anyone-can-check)
- [What already exists, and what is different here](#what-already-exists-and-what-is-different-here)
- [What it is not](#what-it-is-not)
- [Quick start](#quick-start)
- [Run the tests](#run-the-tests)
- [Deploy](#deploy)
- [Project layout](#project-layout)
- [Configuration](#configuration)
- [Security](#security)
- [Troubleshooting](#troubleshooting)
- [Docs](#docs)
- [License](#license)

## The idea

A well-known trader posts "long BTC". Their followers want to know two things: will this call hold, and do the people who backed it still believe it?

Last Call opens small markets on calls that Centaur tracks. Each call comes with the trader's own reason, what would prove it wrong, its time frame, and the traders who back it with a real position. Anyone stakes test tokens on one side. Centaur's record settles the market and the payout is automatic.

Nobody at Last Call decides who won. The trader wrote the "wrong if" line, the backers' positions are what they are, and anyone can challenge a settlement before it pays.

## Two kinds of market

| Market | The question | Settles from | Runs for |
|---|---|---|---|
| **Backers** | "Will half of this call's backers drop out within 24 hours?" | The number of backers still holding a position on the call's side, read from Centaur at open and at close | Hours |
| **Reason** | "Will this reason be proven wrong before its time frame ends?" | Centaur's verdict on the thesis, with its cited sources | Days to weeks |

Backers markets are the main product. They settle the same day, so the result is fast and visible. Only someone with Centaur's backer holdings can settle them. Reason markets are the slower, second product.

## Why it needs Centaur

| Last Call needs | Centaur gives | Without it |
|---|---|---|
| A call tied to real positions | Theses with backers and each backer's current holding side | Opinions with nothing at stake |
| A count of who is still in | `backers.total` and `backers.items[].holding` per thesis | No way to settle a Backers market |
| A rule fixed before anyone stakes | The thesis's `wrongIf` line and its time frame | A rule we would have to invent |
| A neutral ending | The thesis verdict (proven wrong, played out, expired) with citations | Our own judgement, which no one should trust |
| A push the moment a reason ends | `thesis.ended` webhooks | Polling every thesis |

Remove Centaur and there is nothing to bet on and nothing to settle with.

## How a market works

1. **Open.** The market service picks a live thesis, records the opening count of backers still holding (Backers market) or the `wrongIf` line and time frame (Reason market), and opens a pool.
2. **Estimate.** A pricing agent reads Centaur's signals and posts an estimate with up to three plain sentences on why. The estimate is shown next to the live pool split. The agent can only post estimates; it can never stake or move funds.
3. **Stake.** Pools are **parimutuel**: stakes on each side go into one pot, and the winning side splits it in proportion to what each person staked. There is no market maker and no liquidity to provide, which suits markets with few stakers.
4. **Close.** Staking closes before the result can be known: at the end of the window for Backers markets, at the end of the time frame or when the thesis ends for Reason markets.
5. **Propose.** The settlement service reads the result from Centaur and proposes it on-chain with a hash of the full answer and a link to it.
6. **Challenge window.** For 2 hours, anyone can challenge by posting a small bond. A challenge triggers a fresh read from Centaur. If the fresh read disagrees with the proposal, the market refunds everyone and the challenger gets the bond back with a reward. If it agrees, the challenger loses the bond.
7. **Pay.** After the window closes without a successful challenge, the contract pays the winning side.

Full rules: [docs/SETTLEMENT.md](docs/SETTLEMENT.md).

## The demo moment

A Backers market opened in the morning on a fresh call: 12 traders backed it. By the afternoon, 7 have closed their positions without a word. The window closes, the result is proposed, the challenge window passes, and payouts land. A share card appears:

> "Long BTC. 12 traders backed it at 09:00. By 15:00, 7 had quietly left. 71% of stakers saw it coming."

The numbers in that card are an illustration of the format, not a result.

## Limits anyone can check

Every limit below is enforced by the contract, except where it names a server key:

- test tokens only, no real money at any stage;
- a stake cap per wallet per market, and a cap per market;
- only the opener key can open a market, and the opener only uses theses Centaur tracks;
- every result waits 2 hours for a challenge before it pays;
- a pause switch that freezes staking and refunds open markets;
- the pricing agent's key can post estimates and nothing else.

## What already exists, and what is different here

Markets on social-media claims are not new. Others have built "tag a bot on a post and a bet opens under it", with AI agents reading the news to decide the outcome. Live products already run markets on how much people talk about a project, settled by the data provider's own numbers, and people criticise them because nobody can see how the provider decides. Reputation markets on people exist too, and avoid settlement altogether by never ending.

What Last Call does differently:

- **The settlement source is the traders' own record.** Backers markets settle on real positions held or closed, not on what anyone said about them. Reason markets settle on the trader's own "wrong if" line, fixed before the first stake.
- **No model decides the outcome.** Prior work uses an AI to read the news and pick a winner. Here, a model only writes the estimate's explanation.
- **Anyone can challenge a result before it pays.** Prior work posts a hash of its evidence. Last Call does that and adds a window where a wrong result can be reversed.
- **Same-day results.** Backers markets settle in hours, so the result is visible while people still care about the call.

## What it is not

- Not a trading app. It never buys or sells the asset.
- Not advice. The estimate shows what the agent read, with its reasons; the pool shows what stakers think.
- Not a judge. Last Call never decides whether a reason broke or whether a backer left; Centaur's record does, and anyone can check it.

## Quick start

You need [Foundry](https://getfoundry.sh) (`anvil`, `cast`, `forge`), Node 22 or newer, python3 and curl. macOS and Linux both work.

```sh
make -C contracts wallets   # once: creates the four role wallets in contracts/.env (gitignored)
cp -n server/.env.example server/.env.local   # then put your Centaur key in it
make dev
```

`make dev` starts anvil on 8545, deploys the contracts if they are missing (or the chain was reset), starts the API on 8787, the dashboard on 5173 and the landing on 8080, then prints the URLs. The first run installs npm packages. Ctrl-C stops everything it started.

| Open | URL |
|---|---|
| Landing | http://localhost:8080/ |
| App | http://localhost:5173/app/ (http://localhost:8080/app/ redirects there) |
| API | http://localhost:8787/api/health |

To stake from a browser wallet, add a network with RPC `http://127.0.0.1:8545` and chain id 31337, then use the faucet on the Wallet page.

The opener opens no markets on live data today (see [Live status](#live-status)). To see a full market cycle locally, run `make e2e`.

## Run the tests

| What | Command |
|---|---|
| Contracts | `make test-contracts` |
| Server unit tests (no network) | `make test-server` |
| Server live checks against Centaur (needs the key) | `make test-server-live` |
| Dashboard typecheck and tests | `make test-dashboard` |
| All three offline suites | `make test` |
| End to end on a throwaway chain | `make e2e` |
| No X links, no personal names | `make check-links` |
| Shell scripts | `make lint-scripts` |

`make e2e` uses its own ports (8645, 8887) and `.e2e/`, so it runs next to `make dev`. Each step prints PASS, FAIL or SKIP. What each suite covers: [docs/TESTING.md](docs/TESTING.md).

## Deploy

**Local chain.** `make deploy-local` deploys to anvil on 8545 with a 120 second challenge window and writes `contracts/deployments/31337.json`. `make dev` does this for you.

**Base Sepolia (chain 84532).**

```sh
make deploy-sepolia-check   # balances and a gas simulation, never sends
make deploy-sepolia         # deploys if the deployer is funded
```

The script uses the keys in `contracts/.env`, RPC `https://sepolia.base.org` and a 7,200 second (2 hour) challenge window. If the deployer is unfunded it stops with exit code 2 and prints the deployer address and the amount to send. On success it writes `contracts/deployments/84532.json`. Then run the server with `CHAIN_ID=84532 RPC_URL=https://sepolia.base.org`.

**One origin (preview or a host).**

```sh
npm --prefix server run dev   # the API on 8787, in another terminal
make preview                  # builds the dashboard, serves http://localhost:8080
```

`scripts/serve.mjs` has no dependencies. It serves `web/` at `/`, `dashboard/dist` at `/app/` (unknown paths fall back to the app's `index.html`) and proxies `/api/*` to the server. The dashboard is built with an empty `VITE_API_BASE`, so it calls `/api` on its own origin. On a host, run the server and `HOST=0.0.0.0 PORT=<port> node scripts/serve.mjs` behind TLS, and set `PUBLIC_BASE_URL` on the server to the public origin so answer links point at it.

## Project layout

```
contracts/   Foundry: LastCall.sol, TestToken.sol, tests, deploy script, exported ABIs, deployments/
server/      Node API and jobs: Centaur client, opener, agent, proposer, responder, replay
dashboard/   The app (Vite, React), served under /app/
web/         Static landing page
scripts/     dev.sh, e2e.sh, serve.mjs, deploy-base-sepolia.sh, check-links.sh
docs/        Build spec, design, settlement rules, risks, operations, testing
```

## Configuration

Every variable name is listed in [.env.example](.env.example), grouped by the file that holds it. Values never go in that file.

| File (gitignored) | Holds |
|---|---|
| `contracts/.env` | `DEPLOYER_PRIVATE_KEY`, `OPENER_PRIVATE_KEY`, `AGENT_PRIVATE_KEY`, `PROPOSER_PRIVATE_KEY` |
| `contracts/.env.addresses` | `DEPLOYER`, `OPENER`, `AGENT`, `PROPOSER`, `OWNER` |
| `server/.env.local` | `CENTAUR_API_KEY` and the server settings (`PORT`, `RPC_URL`, `CHAIN_ID`, `PUBLIC_BASE_URL`, `DASHBOARD_ORIGIN`, `JOBS`, job intervals) |
| `dashboard/.env.local` | `VITE_API_BASE` (public, compiled into the app) |

The Centaur key is read only by the server. The server reads the role keys from `contracts/.env` at runtime and never copies them.

## Security

- Keys live only in gitignored `.env` files. Nothing in git holds a key, and the scripts never print one. The end-to-end script uses anvil impersonation, so it reads no key at all.
- The browser never sees the Centaur key. The dashboard talks to the server's `/api`, never to Centaur.
- Each role key can do one job: the agent key can only post estimates; the opener key can only open markets; the proposer key proposes and answers challenges; the owner can pause. None of them can move stakes.
- The proposer is a point of trust. The answer hash on chain and the challenge window make a wrong result visible and reversible, but the fresh read comes from the same server. See [docs/RISKS.md](docs/RISKS.md).
- No links to X anywhere: not in the UI, docs or API output. The server and the dashboard both drop such citations. `make check-links` (also in CI) fails on any such link in shipped content.
- The contracts have tests and a fuzz test, not an outside audit.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `contracts/.env missing` | Run `make -C contracts wallets` once. |
| `forge: command not found` | Install Foundry. The scripts add `~/.foundry/bin` to `PATH` themselves. |
| Dashboard says "not answering", log mentions another Vite dev process | Another Vite server runs for `dashboard/`. Stop it, or run `DASH_BYPASS_LOCK=1 make dev`. |
| A port is in use | Set `ANVIL_PORT`, `API_PORT`, `DASH_PORT` or `WEB_PORT` for `make dev`; `E2E_ANVIL_PORT` or `E2E_API_PORT` for `make e2e`. |
| The app shows no markets | Expected on live data today: the opener opens none (see [docs/RISKS.md](docs/RISKS.md)). Check `.dev/server.log` for `opener:` lines. |
| `GET /api/health` reports `centaur: "error"` | The key is missing or wrong in `server/.env.local`, or Centaur is down. What the jobs do then: [docs/OPERATIONS.md](docs/OPERATIONS.md). |
| Wallet transactions fail after restarting anvil | A restarted anvil is a new chain. `make dev` redeploys; reset the account's nonce in the wallet. |
| `/app/` returns "dashboard not built" in preview | Run `make build` (or `make preview`, which builds first). |
| `make deploy-sepolia` stops with NOT FUNDED | Send Base Sepolia ETH (chain 84532, not Ethereum Sepolia) to the printed deployer address. |

## Docs

| File | What is in it |
|---|---|
| [docs/BUILD.md](docs/BUILD.md) | The interface the code follows: contract, API, jobs, dashboard pages |
| [docs/DESIGN.md](docs/DESIGN.md) | Parts, data flow, the contract, the pricing agent |
| [docs/SETTLEMENT.md](docs/SETTLEMENT.md) | Both market types, every outcome, the challenge window, refunds |
| [docs/RISKS.md](docs/RISKS.md) | Open questions, known weaknesses and the measured replay result |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | Jobs and schedules, Centaur outages, pausing, answering a challenge by hand |
| [docs/TESTING.md](docs/TESTING.md) | What each test suite covers and how to run it |
| [contracts/README.md](contracts/README.md) | Contract rules, wallets and deploy details |

## License

MIT. See [LICENSE](LICENSE).
