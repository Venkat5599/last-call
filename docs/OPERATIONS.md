# Operations

How the running system behaves, and what an operator does when something goes wrong. Commands assume the repo root and Foundry on `PATH`.

## What runs

| Process | Started by | Port |
|---|---|---|
| Chain | `anvil` locally, Base Sepolia (84532) for the public deploy | 8545 locally |
| API server and jobs | `npm --prefix server run dev` (or `make dev`) | 8787 |
| Dashboard | Vite dev server in development; static files in `dashboard/dist` in production | 5173 in development |
| Landing and single origin | `node scripts/serve.mjs` | 8080 |

`scripts/serve.mjs` serves `web/` at `/`, the built dashboard at `/app/` and proxies `/api/*` to the server. The server itself serves only `/api`.

On a public host, set `PUBLIC_SITE_URL` (for example `https://lastcall.example`) for `serve.mjs`. Landing HTML pages are then served with `og:image` (and `twitter:image`, if present) rewritten from `/og.png` to `https://lastcall.example/og.png`, and with an `og:url` for the page, because most link-preview scrapers ignore relative image URLs. Nothing else in the HTML changes, and the files in `web/` are not edited. Without `PUBLIC_SITE_URL` the HTML is served byte for byte. Check: `curl -s https://lastcall.example/ | grep -o 'og:image" content="[^"]*"'`.

## Jobs

All jobs live in the server process (`server/src/main.ts`). Each run is skipped if the previous one is still going.

| Job | Schedule | What it does |
|---|---|---|
| Chain sync | every `CHAIN_POLL_SEC` (15 s) | Reads contract events and rebuilds the market list. Runs the challenge responder. |
| Opener | every `OPENER_INTERVAL_MIN` (30 min) | Lists live theses, picks up to `MAX_OPEN_PER_RUN` (3) eligible ones without an active market, chooses (K, W) from `server/data/replay.json`, calls `openMarket`, records the opening holders in `server/data/markets/<id>.json`, then the agent posts an estimate. |
| Estimate agent | right after each open | Starts from the replay base rate, applies the plain rules, posts `bps` and `keccak256(reasons)`. Reasons are kept in `server/data/estimates/<id>.json`. |
| Proposer | every `PROPOSER_INTERVAL_MIN` (5 min) | For every Open market past `closesAt` (chain time): fresh Centaur read, builds the answer JSON, stores it in `server/data/answers/`, calls `propose` with its keccak256. |
| Challenge responder | every chain sync | For a Challenged market: rebuilds holdings at `closesAt` from `/events` and `/positions/open` (fresh reads) and calls `resolveChallenge(id, sameOutcome)`. |

The first run of each job starts 2 seconds after the server starts. `JOBS=off` serves the API without running the opener, proposer or responder. Job timestamps are in `GET /api/health` (`lastOpenRun`, `lastProposeRun`) and in `server/data/state/jobs.json`.

Current fact: the replay's fixed-K table has 5 rows with a base rate between 30% and 70% (see [RISKS.md](RISKS.md)). The opener takes the shortest, at least 1 holder within 7 days, so each market it opens closes 7 days later. Log line: `opener: market <id> on thesis <t>: K=1 of N=<n> within 168h, base rate <pct>% (n=<sample>)`. If a later replay has no row in the band, it logs `opener: no eligible thesis (see replay notes)` and opens nothing.

Past the 7 day resolve timeout the proposer and the challenge responder stop calling the contract for that market and log once that anyone can call `expire(id)`. An expired market shows outcome `invalid` in the API.

## When Centaur is down

- **Reads for pages** use a short cache and the last good response, so the API keeps answering with slightly old data. `GET /api/health` reports `centaur: "error"`.
- **Opener:** opens nothing that run. Opening needs a fresh read.
- **Proposer:** never proposes from a cached answer. It retries on every run. After 1 hour of failures for a market it proposes `Invalid` with an answer of kind `unreachable` that records the first failure time and the error. `Invalid` settles as a refund for everyone.
- **Challenge responder:** retries for 1 hour, then treats the fresh read as `invalid`. If the proposal was not `Invalid`, that upholds the challenge and the market refunds.
- **Rate limit:** the client keeps itself under 900 requests per hour (the free key allows 1,000).

## How to pause

`pause()` is owner only. The owner is the deployer wallet (`OWNER` in `contracts/.env.addresses`). Pausing stops new markets, stakes and proposals, and lets anyone with a stake in an Open market take it back with `refund`. Claims, refunds, challenges and `resolveChallenge` keep working.

Use `--interactive` so the key is typed at a prompt and never lands in shell history:

```sh
LC=$(python3 -c 'import json; print(json.load(open("contracts/deployments/84532.json"))["lastCall"])')
cast send "$LC" "pause()" --interactive --rpc-url https://sepolia.base.org
cast call "$LC" "paused()(bool)" --rpc-url https://sepolia.base.org
# later
cast send "$LC" "unpause()" --interactive --rpc-url https://sepolia.base.org
```

To stop the server's jobs without pausing the contract, restart the server with `JOBS=off`.

## How to answer a challenge by hand

Use this when the responder cannot run (server down, Centaur down for longer than you want to wait).

1. Find the market and its proposal:
   ```sh
   cast call "$LC" "markets(uint256)(uint64,uint8,uint32,uint32,uint64,uint16,uint256,uint256,uint8,uint8,bytes32,uint64,address)" <id> --rpc-url <rpc>
   ```
   Field 9 is the status (2 = Challenged), field 10 the proposed outcome (1 yes, 2 no, 3 invalid).
2. Check the stored answer matches the chain: `curl -s <server>/api/markets/<id>/answer -o answer.json`, then `cast keccak 0x$(xxd -p answer.json | tr -d '\n')` must equal field 11.
3. Recompute the outcome from Centaur yourself: for each opening holder in `answer.json`, did they still hold the thesis side at `closesAt`? YES if at least K (field 4) no longer held.
4. Answer as the proposer wallet:
   ```sh
   cast send "$LC" "resolveChallenge(uint256,bool)" <id> true  --interactive --rpc-url <rpc>   # proposal was right
   cast send "$LC" "resolveChallenge(uint256,bool)" <id> false --interactive --rpc-url <rpc>   # proposal was wrong: refund, bond back plus reward
   ```

A wrong-but-unchallenged proposal cannot be reversed after the window. The only other lever is `pause`, which affects Open markets only.

## Deadlines the contract enforces

`RESOLVE_TIMEOUT` is 7 days. `propose` reverts once 7 days have passed since `closesAt`, and `resolveChallenge` reverts once 7 days have passed since `challengeEndsAt`. After that, anyone can call `expire(id)`: the market goes to Refunding and a challenger gets the bond back without a reward. `refund` runs the same check first. `expire` works while paused. So a silent proposer delays refunds by at most 7 days; it cannot lock stakes.

## Restarts and state

State lives on chain plus `server/data/`. On start the server rebuilds the market list from contract events. `server/data/markets/` holds the opening holders; without that file for a market, the proposer proposes `Invalid` ("Opening holders were not recorded by this server"), so back up `server/data/` on a host. `server/data/replay.json` is committed; the rest of `server/data/` is gitignored.

## Logs

`make dev` writes `.dev/anvil.log`, `.dev/deploy.log`, `.dev/server.log`, `.dev/dashboard.log`, `.dev/web.log`. `make e2e` writes the same kinds of files to `.e2e/`. Server log lines start with an ISO time and the job name (`opener:`, `proposer:`, `responder:`, `agent:`, `chain:`).
