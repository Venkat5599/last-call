# Last Call

**Will a trader's call survive, and will their own backers stay? Stake on it. Centaur's record decides.**

Test tokens only. No real money at any stage.

[![CI](https://github.com/Venkat5599/last-call/actions/workflows/ci.yml/badge.svg)](https://github.com/Venkat5599/last-call/actions/workflows/ci.yml)

## Judge path (3 steps, about 3 minutes)

1. **Open a live market.** Go to https://last-call-delta-seven.vercel.app/app/ and click any market. Each one was opened by the server from a live Centaur thesis on Base Sepolia. Read the question, the trader's reason, the 19-or-so traders holding it, and the estimate with its reasons (it starts from 46% of 317 past cases).
2. **See how it settles.** Click **How it settles** in the sidebar: the rules, the contract limits read from the chain, and the replay table with sample sizes.
3. **Watch a full cycle.** Live markets close on 23 Dec, so the settle step is shown on a local test chain with the clock moved forward 7 days: the [`make e2e` video](#demo-videos) shows open, stake, propose, answer hash match and payout, and `make demo` gives a clickable local copy with a settled market ("Check the answer" shows Match) and a wrong result caught by the verifier.

Want to stake on the live chain? Add Base Sepolia (84532) to your wallet, open **Wallet** in the app and press **Get test tokens**; you need a little Base Sepolia ETH for gas.

## Demo videos

- **Product walkthrough** (3:00): the live markets on Base Sepolia, how it settles, then the full `make e2e` cycle on a local test chain (clock moved forward 7 days): open, stake, propose, answer hash match, payout. It ends on a settled market ("Check the answer" shows Match) and a wrong result caught by the verifier. Script and how it was made: [docs/DEMO-VIDEO.md](docs/DEMO-VIDEO.md).
- **`make e2e` on its own** (0:42): the same cycle as a terminal replay with a LOCAL CHAIN banner on every frame. What it shows and how to reproduce it: [docs/E2E-VIDEO.md](docs/E2E-VIDEO.md).

Both are narrated with a text-to-speech voice. Every number said is on screen or in the repo.

## Live

- **Site:** https://last-call-delta-seven.vercel.app (landing), https://last-call-delta-seven.vercel.app/app/ (dashboard)
- **API:** https://lastcall-api.187-127-137-136.sslip.io (for example [`/api/health`](https://lastcall-api.187-127-137-136.sslip.io/api/health)); the site also serves it at `/api/*`
- **Chain:** Base Sepolia (84532), LastCall `0xCeA7187C110943EbFf9b84EaFDB4AeD674c688bC` ([contracts/deployments/84532.json](contracts/deployments/84532.json))

The landing and dashboard are static files on Vercel; the server and its jobs run in Docker on a VPS behind Caddy. How to redeploy either: [docs/OPERATIONS.md](docs/OPERATIONS.md#hosting).

## Live status

Checked on 16 Dec 2026, after the public deploy. "Verified" means a command in this README was run and passed.

| Part | Built | Verified | Pending |
|---|---|---|---|
| Contracts (`contracts/`) | `LastCall.sol`, `TestToken.sol`, deploy script | `forge test` passes; deployed and exercised on local anvil by `make e2e`. Deployed to Base Sepolia (84532), 2 hour challenge window: LastCall [`0xCeA7187C110943EbFf9b84EaFDB4AeD674c688bC`](https://sepolia.basescan.org/address/0xCeA7187C110943EbFf9b84EaFDB4AeD674c688bC), TestToken [`0x285EE57A2aB854F19085C1d246240a9F3C81FDbd`](https://sepolia.basescan.org/address/0x285EE57A2aB854F19085C1d246240a9F3C81FDbd). Roles and constants read back on chain; source verified on Sourcify (exact match). 114 tests, 100% line coverage of `LastCall.sol`; adversarial review in [contracts/AUDIT.md](contracts/AUDIT.md) | Not audited by an outside firm |
| Server (`server/`) | Centaur client, HTTP API, opener, estimate agent, proposer, challenge responder, replay | 96 unit tests pass; the 10 live Centaur checks pass with a key; on a local chain the server's own opener opened 3 markets on live theses, and `make e2e` saw the proposer propose from a fresh read and the served answer hash match the chain. Each answer records its chain id, contract, wall-clock `readAt` and the chain head at read time (`readBlock`). The challenge responder upholds a challenge when the stored answer is missing or does not hash to `answerHash`; `eth_getLogs` steps shrink on RPCs that cap the block range | Reason markets are built (opener, estimate, watcher, proposer), but none open: in a sample of past theses only 1 of 79 seven-day windows ended proven wrong, so no window gives a fair 30% to 70% bet. The server says so in `/api/replay` instead of opening lopsided markets. Ends are found by polling, not webhooks |
| Replay (`server/data/replay.json`) | 88 days, 54 live theses, fixed K = 1, 2, 3 over 1 to 30 days | Published at `GET /api/replay`. 5 of 15 (K, W) pairs have a usable base rate between 30% and 70%; the opener uses the shortest: at least 1 holder closes within 7 days, 46.4% of 317 past windows | Holders are counted among today's backers only, which can bias the rates. See [docs/RISKS.md](docs/RISKS.md) |
| Dashboard (`dashboard/`) | Markets, market detail, results, how it settles, wallet | 109 tests, typecheck and production build pass; checked through the public URL on Base Sepolia; QA bugs D-01 to D-08 fixed | |
| Verifier (`verifier/`) | Independent CLI anyone can run with their own Centaur key | 44 tests; on a local chain it agreed with an honest proposal and caught and challenged two wrong ones, and both markets were refunded | Needs a funded wallet of your own to challenge on Base Sepolia |
| Landing (`web/`) | Static page | Live on Vercel; checked at 4 widths with no console errors | |
| End to end | `scripts/e2e.sh` | 15 passed, 0 failed, 0 skipped: the server's own opener opened a market on a live thesis, and the chain clock was moved forward 7 days on the local chain so it could settle | |
| Integration QA | [docs/QA.md](docs/QA.md): every API route, server job, contract path, dashboard page and the landing on one local chain | Done. Server, web and root bugs (S-01, S-02, W-01, R-01) fixed and re-tested; contracts had none | |
| CI | `.github/workflows/ci.yml` | Runs on every push to GitHub (badge at the top) | |
| Hosting | Vercel (landing, dashboard, `/api` rewrite) and a Docker container on a VPS (server and jobs): `scripts/deploy-vercel.sh`, `scripts/deploy-vps.sh` | Through the public URL: landing and `/app/` load, `/api/health` returns `ok: true` on chain 84532, the server's opener has opened Backers markets on Base Sepolia from live theses, and market detail renders | No live market has settled yet: the first close on 23 Dec 2026. Until then the settle step is shown on a local chain (`make e2e`, `make demo`) |

## Contents
- [Judge path](#judge-path-3-steps-about-3-minutes)
- [Demo videos](#demo-videos)
- [Live](#live)
- [Live status](#live-status)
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
- [Run your own verifier](#run-your-own-verifier)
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
| **Backers** | "Will at least 1 of the 19 holders close their position within 7 days?" | Which of the holders at open still hold a position on the call's side at close, read from Centaur | About a week (1 to 4 weeks) |
| **Reason** | "Will this reason be proven wrong within N days?" | How Centaur ended the thesis (proven wrong, played out, expired), read by polling | 7 to 30 days |

Backers markets are the main product. Only someone with Centaur's backer holdings can settle them. The question is always "at least K of the N holders within W". K and W come from a replay of the last 88 days: the server only uses a pair whose past rate was between 30% and 70%, and takes the shortest such window. Today that is K = 1 within 7 days, which came true in 46.4% of 317 past windows. That rate counts only traders who still back the call today, so it can be biased. Reason markets are the second product. They are built, but none open today, because the history gives no fair window (see Live status).

## Why it needs Centaur

| Last Call needs | Centaur gives | Without it |
|---|---|---|
| A call tied to real positions | Theses with backers and each backer's current holding side | Opinions with nothing at stake |
| A count of who is still in | `backers.total` and `backers.items[].holding` per thesis | No way to settle a Backers market |
| A rule fixed before anyone stakes | The thesis's `wrongIf` line and its time frame | A rule we would have to invent |
| A neutral ending | The thesis verdict (proven wrong, played out, expired) with citations | Our own judgement, which no one should trust |
| A way to know a reason ended | The thesis `status` and `end` (`at`, `reason`), read every 10 minutes | No settlement source for Reason markets |

Remove Centaur and there is nothing to bet on and nothing to settle with.

## How a market works

1. **Open.** The market service picks a live thesis, records the opening count of backers still holding (Backers market) or the `wrongIf` line and time frame (Reason market), and opens a pool.
2. **Estimate.** A pricing agent reads Centaur's signals and posts an estimate with up to three plain sentences on why. The estimate is shown next to the live pool split. The agent can only post estimates; it can never stake or move funds.
3. **Stake.** Pools are **parimutuel**: stakes on each side go into one pot, and the winning side splits it in proportion to what each person staked. There is no market maker and no liquidity to provide, which suits markets with few stakers.
4. **Close.** Staking closes before the result can be known: at the end of the window for Backers markets, at the end of the time frame or when the thesis ends for Reason markets.
5. **Propose.** The settlement service reads the result from Centaur and proposes it on-chain with a hash of the full answer and a link to it.
6. **Challenge window.** For 2 hours, anyone can challenge by posting a small bond. A challenge first checks that the stored answer hashes to the `answerHash` on chain; if it is missing or does not match, the challenge is upheld. Otherwise it triggers a fresh read from Centaur. If the fresh read disagrees with the proposal, the market refunds everyone and the challenger gets the bond back with a reward. If it agrees, the challenger loses the bond.
7. **Pay.** After the window closes without a successful challenge, the contract pays the winning side.

Full rules: [docs/SETTLEMENT.md](docs/SETTLEMENT.md).

## The demo moment

A market takes a week to settle on its own, so the demo shows the parts that are fast and true today:

1. **Check the answer yourself.** On a proposed market, press "Check the answer". The browser downloads the stored Centaur answer, hashes it (keccak256) and compares it with the hash on chain. They match, or the page says they do not.
2. **The challenge window.** Before a result pays, anyone can post a bond to challenge it. The server re-reads Centaur and either confirms the result or refunds the market.
3. **A full cycle on a local chain.** `make e2e` lets the server's own opener open a market on a live call (in the last run: at least 1 of 19 holders within 7 days, base rate 46.4%), stakes from two wallets, then moves the local chain's clock forward 7 days. This time warp only exists on the local test chain. The proposer reads Centaur, proposes, the answer hash matches the chain, and the payouts add up.

On a public chain, the same market would take the full 7 days.

## Limits anyone can check

Every limit below is enforced by the contract, except where it names a server key:

- test tokens only, no real money at any stage;
- a stake cap per wallet per market, and a cap per market;
- only the opener key can open a market, and the opener only uses theses Centaur tracks;
- every result waits 2 hours for a challenge before it pays;
- if no result is proposed within 7 days of close, or a challenge goes unanswered for 7 days, anyone can expire the market and every stake is refunded;
- a pause switch that freezes staking and refunds open markets;
- the pricing agent's key can post estimates and nothing else.

## What already exists, and what is different here

Markets on social-media claims are not new. Others have built "tag a bot on a post and a bet opens under it", with AI agents reading the news to decide the outcome. Live products already run markets on how much people talk about a project, settled by the data provider's own numbers, and people criticise them because nobody can see how the provider decides. Reputation markets on people exist too, and avoid settlement altogether by never ending.

What Last Call does differently:

- **The settlement source is the traders' own record.** Backers markets settle on real positions held or closed, not on what anyone said about them. Reason markets settle on the trader's own "wrong if" line, fixed before the first stake.
- **No model decides the outcome.** Prior work uses an AI to read the news and pick a winner. Here, a model only writes the estimate's explanation.
- **Anyone can challenge a result before it pays.** Prior work posts a hash of its evidence. Last Call does that and adds a window where a wrong result can be reversed.
- **Odds set from history.** Each Backers question is sized so it came true 30% to 70% of the time in the past 88 days. Results take about a week, not hours.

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

`make dev` starts anvil on 8545, deploys the contracts if they are missing (or the chain was reset), starts the API on 8787, the dashboard on 5173 and the landing on 8080, then prints the URLs. The first run installs npm packages. Ctrl-C stops everything it started. A taken port is not fatal: it moves to the next free one and prints it. If another Vite dev server already runs for `dashboard/`, it starts its own with Vite's `--bypass-lock` (set `DASH_BYPASS_LOCK=0` to turn that off). The dashboard gets `VITE_SITE_URL=http://localhost:<web port>/` for its "Back to site" link.

Open the landing through a server (`make dev`, `make preview` or `scripts/serve.mjs`), not as `web/index.html` from disk or from a plain static server: its `/app/` links need the single origin.

| Open | URL |
|---|---|
| Landing | http://localhost:8080/ |
| App | http://localhost:5173/app/ (http://localhost:8080/app/ redirects there) |
| API | http://localhost:8787/api/health |

To stake from a browser wallet, add a network with RPC `http://127.0.0.1:8545` and chain id 31337, then use the faucet on the Wallet page.

The opener runs a few seconds after the API starts and opens up to 3 Backers markets on live theses. They close in 7 days. To see a full market cycle in a minute, run `make e2e` (it moves the local chain's clock forward).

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

## Run your own verifier

The proposer is one key, and it also answers challenges. You do not have to trust it: `verifier/` checks every proposal with your own Centaur key. It fetches the stored answer, checks its hash against the chain, works out the outcome again from Centaur (Backers: who held at close, rebuilt from events and open positions; Reason: how the thesis ended), and with `--challenge` and your own funded wallet challenges a wrong result inside the window. It is a dry run by default.

```bash
cd verifier && npm ci && cd ..
CENTAUR_API_KEY=your-own-key npx tsx verifier/src/cli.ts check \
  --rpc https://sepolia.base.org --deployment contracts/deployments/84532.json --api https://your-last-call-host
# keep watching and act: add VERIFIER_PRIVATE_KEY=0x... and use `watch --interval-min 5 --challenge`
```

It still trusts Centaur's data; it removes trust in our proposer. `./verifier/scripts/demo-local.sh` shows it agreeing with an honest proposal and catching and challenging two wrong ones on a local chain. Details and limits: [docs/VERIFIER.md](docs/VERIFIER.md).

## Deploy

**Local chain.** `make deploy-local` deploys to anvil on 8545 with a 120 second challenge window and writes `contracts/deployments/31337.json`. `make dev` does this for you.

**Base Sepolia (chain 84532).**

```sh
make deploy-sepolia-check   # balances and a gas simulation, never sends
make deploy-sepolia         # deploys if the deployer is funded
```

The script uses the keys in `contracts/.env`, RPC `https://sepolia.base.org` and a 7,200 second (2 hour) challenge window. If the deployer is unfunded it stops with exit code 2 and prints the deployer address and the amount to send. On success it writes `contracts/deployments/84532.json`. Then run the server with `CHAIN_ID=84532 RPC_URL=https://sepolia.base.org`. That RPC caps `eth_getLogs` at 200 blocks; the server halves its step on the error by itself, or set `LOGS_BLOCK_RANGE=200` (the live server uses `https://base-sepolia-rpc.publicnode.com`, which takes 9,000).

**Public hosting.** `scripts/deploy-vps.sh` builds the server image and runs it in Docker behind Caddy; `scripts/deploy-vercel.sh` puts the landing and the dashboard on Vercel with `/api/*` rewritten to it. Details: [docs/OPERATIONS.md](docs/OPERATIONS.md#hosting).

**Clickable local demo.** `make demo` builds a local copy with open, settled and reversed markets from live Centaur data; `make demo-stop` stops it. See [docs/DEMO.md](docs/DEMO.md).

**One origin (preview or a host).**

```sh
npm --prefix server run dev   # the API on 8787, in another terminal
make preview                  # builds the dashboard, serves http://localhost:8080
```

`scripts/serve.mjs` has no dependencies. It serves `web/` at `/`, `dashboard/dist` at `/app/` (unknown paths fall back to the app's `index.html`) and proxies `/api/*` to the server. The dashboard is built with an empty `VITE_API_BASE`, so it calls `/api` on its own origin. On a host, run the server and `HOST=0.0.0.0 PORT=<port> node scripts/serve.mjs` behind TLS, and set `PUBLIC_BASE_URL` on the server to the public origin so answer links point at it. Set `PUBLIC_SITE_URL=https://<your-host>` for `serve.mjs` too: link-preview scrapers (Slack, LinkedIn, Facebook) need an absolute `og:image`, so when it is set the landing HTML is served with `og:image` rewritten to `https://<your-host>/og.png` and an `og:url` for the page. Unset (local runs), `web/` is served byte for byte and `og:image` stays `/og.png`.

## Project layout

```
contracts/   Foundry: LastCall.sol, TestToken.sol, tests, deploy script, exported ABIs, deployments/
server/      Node API and jobs: Centaur client, opener, agent, proposer, responder, replay
dashboard/   The app (Vite, React), served under /app/
verifier/    Independent watchtower CLI: re-checks every proposal with your own key, can challenge
web/         Static landing page
scripts/     dev.sh, e2e.sh, demo-prep.sh, serve.mjs, deploy-base-sepolia.sh, deploy-vps.sh, deploy-vercel.sh, check-links.sh
ops/         vercel.json template (static site plus the /api rewrite)
docs/        Build spec, design, settlement rules, risks, operations, testing, QA, verifier, demo videos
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
- The proposer is a point of trust. Three things limit it: the answer hash on chain lets anyone check the stored answer; a challenge is upheld when that answer is missing or does not match; and the [verifier](#run-your-own-verifier) re-derives every result with someone else's Centaur key and challenges a wrong one. It still trusts Centaur's data. See [docs/RISKS.md](docs/RISKS.md).
- No links to X anywhere: not in the UI, docs or API output. The server and the dashboard both drop such citations. `make check-links` (also in CI) fails on any such link in shipped content.
- The contracts have 114 tests, fuzz tests and an adversarial review ([contracts/AUDIT.md](contracts/AUDIT.md)); 4 findings were fixed, including a timeout so stakes can never be locked. There is no outside audit.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `contracts/.env missing` | Run `make -C contracts wallets` once. |
| `forge: command not found` | Install Foundry. The scripts add `~/.foundry/bin` to `PATH` themselves. |
| Dashboard says "not answering", log mentions another Vite dev process | Vite 8 allows one dev server per project unless `--bypass-lock` is passed. `make dev` now detects a live Vite dev server for `dashboard/` (its lock in `dashboard/node_modules/.vite/lock`) and passes `--bypass-lock` itself. Force it with `DASH_BYPASS_LOCK=1 make dev`, or turn detection off with `DASH_BYPASS_LOCK=0`. |
| A port is in use | `make dev` moves to the next free port and prints which (an EVM node with chain id 31337 already on `ANVIL_PORT` is reused). Choose ports with `ANVIL_PORT`, `API_PORT`, `DASH_PORT` or `WEB_PORT`; `E2E_ANVIL_PORT` or `E2E_API_PORT` for `make e2e`. |
| The app shows no markets | The opener needs `server/data/replay.json`, a Centaur key and live theses with at least 6 holders. Check `.dev/server.log` for `opener:` lines. |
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
| [docs/VERIFIER.md](docs/VERIFIER.md) | The independent verifier: how to run it, what it can and cannot catch |
| [docs/QA.md](docs/QA.md) | Integration QA findings and the commit that fixed each |
| [docs/DEMO.md](docs/DEMO.md), [docs/DEMO-VIDEO.md](docs/DEMO-VIDEO.md), [docs/E2E-VIDEO.md](docs/E2E-VIDEO.md) | The local demo, and the scripts of both videos |
| [contracts/AUDIT.md](contracts/AUDIT.md) | Adversarial review of the contracts: findings and fixes |
| [contracts/README.md](contracts/README.md) | Contract rules, wallets and deploy details |

## License

MIT. See [LICENSE](LICENSE).
