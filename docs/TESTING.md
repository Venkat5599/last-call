# Testing

Five suites. The first four need no secrets except the live Centaur checks; CI runs the contract, server unit and dashboard suites plus the policy and shell checks (`.github/workflows/ci.yml`).

| Suite | Command | Needs | In CI |
|---|---|---|---|
| Contracts | `make test-contracts` (`cd contracts && forge test`) | Foundry | yes |
| Server unit | `make test-server` (`cd server && npm test`) | Node 22+ | yes |
| Server live | `make test-server-live` (`cd server && npm run test:contract`) | `CENTAUR_API_KEY` in `server/.env.local` | no |
| Dashboard | `make test-dashboard` (typecheck, then `npm test`) | Node 22+ | yes, plus `npm run build` |
| End to end | `make e2e` | Foundry, Node, python3, `contracts/.env`; `server/.env.local` for the full path | no |
| Policy | `make check-links` | bash, grep | yes |

`make test` runs contracts, server unit and dashboard in that order.

## Contracts (`contracts/test/`)

`LastCall.t.sol` and `TestToken.t.sol`. Suites: deploy (roles and constants), open (opener only, bad arguments), stake (caps per wallet across both sides, per side pool cap, after close, while paused), propose (proposer only, once, not before close), payout (parimutuel shares, fee, rounding remainder to the last claimer, empty winning pool refunds, Invalid refunds, challenge confirmed and upheld), pause (refunds from Open markets, what still works while paused), reentrancy (a token that calls back into the contract), and a fuzz test that every token staked ends up paid out or in the fee pool. TestToken: faucet amount and 24 hour cooldown.

## Server unit (`server/test/*.test.ts`)

Runs against fakes of Centaur and the chain (`server/test/fakes.ts`, `server/test/helpers.ts`), no network. Covers holder counting and eligibility, the Backers and Reason outcome functions, the (K, W) choice from the replay, the estimate rules and the reasons hash, answer storage and its keccak256, the Centaur client (cache, last good reads, budget), the jobs (opener, proposer, Centaur down then `Invalid` after 1 hour, challenge responder) and the HTTP API shapes in BUILD.md, including dropping links to X from citations, plain-decimal market ids only (`0x0`, `0e0`, `+0`, ` 0` give 404 on both market routes), and the chain context in each answer (`chainId`, `lastCall`, `readBlock` number and timestamp beside `readAt`). `server/vitest.config.ts` excludes `test/live/`.

## Server live (`server/test/live/`)

Seven checks against the real Centaur API that the shapes BUILD.md relies on still hold: the thesis list fields, a complete backers page, asset names, rebuilding current holders from `/events` and `/positions/open`, list pagination, 422 on a bad query value, 404 on a missing thesis. Uses a handful of requests. Never run in CI because it needs the key.

## Dashboard (`dashboard/tests/`)

`lib.test.ts` (API client, formatters, the X link filter, replay normaliser, exported ABI matches what the app calls), `rules.test.ts` (which actions are allowed in which market state, in plain words) and `components.test.tsx` (pages render from fixtures in `dashboard/tests/fixtures.ts`, never render a link to X). jsdom, no server.

## End to end (`scripts/e2e.sh`)

Runs on its own ports (anvil 8645, API 8887) and data dir (`.e2e/`), so it can run next to `make dev`. Each step prints PASS, FAIL or SKIP with the reason. A step that cannot run is skipped, never passed. Exit code 1 on any FAIL.

1. Start a fresh anvil.
2. Deploy with `contracts/script/deploy.sh local` (120 s challenge window). The tracked `contracts/deployments/31337.json` is restored afterwards.
3. Start the server against that deployment with a 3 second proposer interval; wait for `GET /api/health` to report `ok` and the same contract.
4. The server's own opener runs once, 2 seconds after start, with `MAX_OPEN_PER_RUN=1`: it reads live theses, picks one with 6 to 50 backers and at least 6 holders, chooses (K, W) from the replay's fixed-K table, opens the market and records the opening holders. The step reports the thesis, K, N, W and base rate.
5. The estimate agent posts its estimate on that market. Without a server, a clearly labelled contract-only fallback opens a market on thesis 0 so staking and payout still run.
6. Two anvil accounts take the faucet, approve and stake on both sides.
7. Warp past `closesAt` with `evm_increaseTime` and `evm_mine` (about 7 days of chain time, local chain only); a late stake must revert.
8. The server's proposer must propose from a fresh Centaur read. Without a server, a clearly labelled contract-only fallback proposes `No` so the payout math still runs.
9. The `Proposed` event carries the on-chain `answerHash`, and `keccak256` of the bytes served at `GET /api/markets/:id/answer` equals it. The answer must also name chain 31337, the deployed contract and the chain head at read time (`readBlock.number` and `readBlock.timestamp`).
10. Warp past the challenge window, both wallets claim (or refund for `Invalid`), and each balance change must equal the parimutuel formula: stake back plus `stake * (losingPool - 2% fee) / winningPool`, the last claimer taking the rounding remainder. A second claim must revert, and the contract must hold exactly the fee pool afterwards.

Last run (16 Dec 2026, local, after the QA fixes): 14 passed, 0 failed, 0 skipped. The server's opener opened thesis 7237 with K = 1 of N = 19 within 7 days (base rate 46.4%, n = 317); after the time warp of 167 h it proposed `No` with 0 of 19 opening holders closed. The served answer hashed to the chain and recorded `readBlock` 17 at chain time 2026-12-23T06:31:03Z, a week ahead of its wall-clock `readAt`, which is the time-warp case S-02 in [QA.md](QA.md) is about.

## Results after the last gaps (16 Dec 2026)

| Check | Result |
|---|---|
| `make test-server` | 11 files, 96 tests passed (new: responder upholds on a missing or mismatched stored answer; `eth_getLogs` step halves on 413 / range errors); `npm run typecheck` clean |
| `make test-server-live` | 10 of 10 live Centaur checks passed |
| `make test-dashboard` + `VITE_API_BASE= npm run build` | typecheck clean, 12 files, 109 tests passed (new: thesis-ended warning and wrongIf on Reason markets); build ok |
| `cd verifier && npm test` | 4 files, 44 tests passed (new: Reason rule parity with `server/src/core/reason.ts`, no drift); typecheck clean |
| `make e2e` | 15 passed, 0 failed, 0 skipped |
| `make check-links` | ok: no links to X, no personal names |

## Results after the QA fixes (16 Dec 2026)

| Check | Result |
|---|---|
| `make test-server` | 8 files, 60 tests passed; `npm run typecheck` clean |
| `make test-server-live` | 7 of 7 live Centaur checks passed |
| `make e2e` | 14 passed, 0 failed, 0 skipped |
| `make check-links` | ok: no links to X, no personal names |
| `make preview` smoke (port 8090, API on 8797) | `/` 200, `/app/` 200, `/app` 301, `/api/health` 200 JSON through the proxy, `/og.png` 200; the built bundle has no `localhost:8787` |
| `scripts/serve.mjs` with and without `PUBLIC_SITE_URL` | unset: `/` byte-identical to `web/index.html`; set to `https://lastcall.example/`: `og:image` is `https://lastcall.example/og.png`, `og:url` is added, nothing else differs |
| `scripts/lib.sh` helpers for `dev.sh` | `free_port` skips taken and reserved ports; `vite_lock_held` is true only for a live `dev` lock (not for a dead pid or a `build` lock) |

The new S-01 test fails on the code before the fix (`/api/markets/0x0` answered 200) and passes after it.

## Policy (`scripts/check-links.sh`)

Fails on any link to X in shipped content (`web/`, `dashboard/src`, `server/src`, `scripts/`, `README.md`, `docs/`), and on personal names anywhere outside `node_modules/` and `.git/`. The filter code that blocks X links and the tests that prove it works are excluded from the link check, because they must name those domains.
