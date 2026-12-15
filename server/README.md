# Last Call server

Reads Centaur, opens Backers markets, posts estimates, proposes outcomes, answers challenges, and serves the HTTP API the dashboard uses. The interface is fixed in `docs/BUILD.md`.

## Run

```sh
cd server
npm install
cp .env.example .env.local      # then set CENTAUR_API_KEY
npm run replay                  # writes data/replay.json from live Centaur data
npm run dev                     # API on http://localhost:8787, jobs on
```

Against a local anvil deployment:

```sh
cd contracts && script/deploy.sh local     # writes contracts/deployments/31337.json
cd ../server && npm run dev
```

The server reads `contracts/deployments/31337.json` and the role keys in `contracts/.env` at runtime. It never copies the keys. If the deployment file is missing, the API still runs (no markets) and checks for it every 30 seconds.

Other scripts:

- `npm test`: unit tests, no network.
- `npm run test:contract`: live checks against Centaur, about 10 requests.
- `npm run typecheck`, `npm run build`, `npm start` (runs `dist/`).
- `npm run replay -- --fresh`: clear the raw page cache and read everything again.

## Environment

Set in `server/.env.local` (never committed). Names only:

| Name | Default | What |
|---|---|---|
| `CENTAUR_API_KEY` | none | Centaur key. Server only. |
| `CENTAUR_BASE_URL` | `https://api.centaur.io/v2` | |
| `PORT` | `8787` | |
| `PUBLIC_BASE_URL` | `http://localhost:8787` | Used in each proposal's `answerUri`. |
| `DASHBOARD_ORIGIN` | none | Extra CORS origins, comma separated. `http://localhost:5173` is always allowed. |
| `RPC_URL` | `http://127.0.0.1:8545` | |
| `CHAIN_ID` | `31337` | |
| `DEPLOYMENT_FILE` | `../contracts/deployments/<CHAIN_ID>.json` | |
| `CONTRACTS_ENV_FILE` | `../contracts/.env` | Holds `OPENER_PRIVATE_KEY`, `AGENT_PRIVATE_KEY`, `PROPOSER_PRIVATE_KEY`. |
| `DATA_DIR` | `data` | |
| `JOBS` | `on` | `off` serves the API only. |
| `OPENER_INTERVAL_MIN` | `30` | |
| `PROPOSER_INTERVAL_MIN` | `5` | |
| `CHAIN_POLL_SEC` | `15` | |
| `MAX_OPEN_PER_RUN` | `3` | |

## What each job does

**Replay** (`src/replay.ts`, run by hand). Takes live theses (active and emerging) with 6 to 50 backers. For each one it rebuilds every backer's positions on the thesis asset and side over the last 89 days from `/events` and `/positions/open`, and checks the rebuild against the holders Centaur reports now. For W of 24, 72 and 168 hours and K of 1/4, 1/3 and 1/2 of N, it counts how often at least K of the holders at a start time no longer held W hours later. Start times step by W, so windows on one thesis do not overlap. Starts with fewer than 6 holders are skipped. Rows with fewer than 20 samples are marked `usable: false` and never used. Raw pages are cached in `data/cache/` so a rerun costs no requests.

**Opener** (every 30 minutes). Reads the thesis list fresh. Takes theses with no active market, at most 50 backers on one page and at least 6 holders. Picks (K, W) from the replay: a usable row with a rate from 30% to 70%, closest to 50%. If no row qualifies, it opens nothing. Calls `openMarket`, saves the opening holders to `data/markets/<id>.json`, then runs the estimate agent.

**Estimate agent.** Starts at the replay rate for the chosen (K, W). Adds 5 points per backer who closed on the thesis side in the last 24 hours (3 at most). Adds 5 points when the opposing theses have at least half as many backers. Adds 5 points when importance fell 10% or more since a reading at least 20 hours old, and subtracts 5 when it rose 10% or more. Clamps to 1 to 99. Writes up to 3 sentences from templates, and refuses to post if any number in them is not one of its inputs. Posts `bps` and `keccak256` of the JSON-encoded sentences, and keeps the sentences in `data/estimates/<id>.json`.

**Proposer** (every 5 minutes). For each open market past `closesAt` (chain time), reads Centaur fresh. Backers: counts the opening holders who no longer hold the thesis side, using the backers page and `/positions/open` for anyone no longer listed. Reason: proven wrong before close is YES, deleted or merged is Invalid, anything else is NO. Writes the answer to `data/answers/<id>.json` and proposes with `keccak256` of those exact bytes. If Centaur cannot be read, it tries again on each run. After 1 hour of failures it proposes Invalid with an answer that says so. It never proposes from a cache.

**Challenge responder** (on each chain poll). For a challenged market, reads Centaur fresh and rebuilds who held the thesis side at `closesAt` from `/events` and `/positions/open`. Calls `resolveChallenge(id, true)` when that matches the proposal and `false` when it does not.

**Chain view.** On start the server reads every contract event from the deployment block, then every market. It polls for new events every 15 seconds.

## Centaur use

- Free key: 1,000 requests per hour. The client stops at 900 per hour on its own.
- Display reads are cached for 2 minutes. On a network, auth, rate-limit or server error they fall back to the last good answer.
- Anything that records state (opening, estimates, proposals, challenges) uses fresh reads with no fallback.
- Citations that link to x.com or twitter.com are dropped from all output.

## Files under `data/`

| Path | Committed | What |
|---|---|---|
| `replay.json` | yes | The replay table, served at `/api/replay`. |
| `cache/` | no | Raw Centaur pages used by the replay. |
| `markets/`, `estimates/`, `answers/`, `state/` | no | Runtime records, tied to one contract address. |
