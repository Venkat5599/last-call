# Integration QA

Run on HEAD `113f076` (clean `server/` and `dashboard/` trees), 16 Dec 2026, against the current contracts (with `expire()`, `Expired`, `TooLate`).

Setup, all on separate ports so nothing touched other agents' processes:

| Part | Where |
|---|---|
| anvil | `127.0.0.1:8546`, chain id 31337 |
| contracts | `FORCE=1 RPC_URL=http://127.0.0.1:8546 contracts/script/deploy.sh local`, challenge window 120 s. The script only writes `contracts/deployments/31337.json`, so that file was copied first and restored byte for byte afterwards (`cmp` clean). The QA copy lives outside the repo. |
| server | `npx tsx src/main.ts`, `PORT=8798` (8788 was taken by `dashboard/e2e/fixture-server.mjs`), `DATA_DIR` and `DEPLOYMENT_FILE` outside the repo, real Centaur key from `server/.env.local`, jobs on, `PROPOSER_INTERVAL_MIN=0.5`, `CHAIN_POLL_SEC=5` |
| dashboard | `VITE_API_BASE=http://localhost:8798 npx vite --port 5174 --bypass-lock` |
| landing | `web/` with a plain static server on 8091; single origin with `node scripts/serve.mjs` on 8093 (`APP_DIR` = a fresh `VITE_API_BASE= vite build` outside the repo) |

Tools, all outside the repo in `~/.hermes/cache/scratch/lc-qa/`: `check.py` (checks every response against the types in `docs/BUILD.md`, the status filters, and scans every body for x.com/twitter.com), `chain.mjs` (viem against anvil's default accounts: faucet, approve, stake, challenge, claim, refund, expire, warp, keccak), and `shots/` (every screenshot named below).

## Bugs

### Dashboard

| ID | Severity | Owner |
|---|---|---|
| D-01 | High | dashboard |

**Countdowns and open/closed state use the wall clock, not chain time.** On a chain whose time has moved ahead (the labelled local time-warp demo in the README; also any testnet drift), the app shows wrong states and offers dead actions.

- Repro: open a market, then `evm_increaseTime` past `closesAt` (and past `closesAt + 7 d`), `evm_mine`. Open `#/markets`, `#/market?id=N`.
- Expected: "Closes", "Challenge window ends", "release the stakes from" and the Open tab follow the latest block timestamp. A market past `closesAt` is not offered for staking.
- Actual:
  - Markets 7 and 8 were 7 days past `closesAt + RESOLVE_TIMEOUT` on chain (proposer logged "past the 7 day resolve timeout"). They are still listed under **Open 5** with "Closes in 27 days 23 h", and their detail page shows the full Stake panel. A stake would revert `MarketClosed`. (`shots/exp-markets-1440.png`, `shots/exp-m7-expirable-1440.png`)
  - Market 1, just proposed with a 120 s window: "Challenge window ends in **7 days**" (`shots/m1-proposed-1440.png`). Markets 3, 4 and 5, whose windows had ended on chain: "Challenge window ends in 14 days" (`shots/waiting2-1440.png`).
  - Market 4, a challenge left unanswered past the timeout: "anyone can release the stakes from 6 Jan, 11:52", in the future tense, while chain time was already 6 Jan 11:53 and `refund(4)` went through (it expired the market lazily).
- Fix: read the latest block timestamp in `startConfig` and keep an offset `chainNow - Date.now()`, refreshed every 15 to 30 s. Apply it in `useNow` (`src/lib/hooks.ts`), `src/pages/markets.tsx:14` (`t <= Date.now()`) and `src/pages/wallet.tsx:143`. The tests can stay as they are with offset 0.

| ID | Severity | Owner |
|---|---|---|
| D-02 | Medium | dashboard |

**A market that expired with no proposal says a proposal is coming.**

- Repro: market 6 staked 7 yes and 3 no. Warp past `closesAt + 7 d` with no proposal, then `expire(6)`. Open `#/market?id=6`.
- Expected: "No result: nobody proposed within 7 days of close, so everyone is refunded. Use Refund." This matches API `status: "refunding", outcome: "invalid"`.
- Actual: badge says Refunding, but the Result panel says "Staking has closed. The server reads Centaur fresh and proposes the result within a few minutes.", then "Release stakes: Stakes are already released". (`shots/exp-m6-1440.png`, `src/pages/market.tsx:285-291`)
- Fix: in `ProposalPanel`, when there is no proposal and status is `refunding` (or outcome is `invalid`), show the expired or paused text instead of the "proposes within a few minutes" line.

| ID | Severity | Owner |
|---|---|---|
| D-03 | Medium | dashboard |

**The replay table marks every row "Used".**

- Repro: open `#/rules` against the live `data/replay.json` (15 fixed-K rows, all with a sample of 20 or more).
- Expected: per the page's own text and BUILD.md, only rows with a rate between 30% and 70% are eligible (5 of 15), and the opener uses one of them (K=1 within 7 days, 46.4% of 317). Rows such as "3 of 1 day, 0%" and "1 of 30 days, 83%" are not used.
- Actual: all 15 rows carry a green **Used** pill (`shots/open-rules-1440.png`). `src/pages/rules.tsx:163` keys the pill on `r.usable`, which only means the sample is 20 or more.
- Fix: rename the column to "Sample ≥ 20" or "Usable". Alternatively, show "Used" only for the rows in the 30–70% band and highlight the row the opener picks (the shortest window in band, as the footnote says).

| ID | Severity | Owner |
|---|---|---|
| D-04 | Medium | dashboard (and its README) |

**A production build made as the dashboard README says calls `http://localhost:8787`, not its own origin.**

- Repro: `cd dashboard && cp .env.example .env && npm run build` (README lines 9–11), then `node scripts/serve.mjs` with the API anywhere other than localhost:8787 (or on a real host).
- Expected: `/app/` calls `/api` on its own origin (root README: "built with an empty VITE_API_BASE").
- Actual: `src/lib/api.ts:4` falls back to `"http://localhost:8787"`, which gets baked into the bundle. The `dashboard/dist` in the work tree at QA time (built 11:36) contains `http://localhost:8787` (`grep -l localhost:8787 dashboard/dist/assets/*.js`). Served on one origin, the app shows "The Last Call server is not answering. It should be at http://localhost:8787". Only `make build` (`VITE_API_BASE= npm run build`) does it right.
- Fix: `const fallback = import.meta.env.PROD ? "" : "http://localhost:8787"`. Make the dashboard README build step `VITE_API_BASE= npm run build`, or point it at `make build`.

| ID | Severity | Owner |
|---|---|---|
| D-05 | Low | dashboard |

**The payout panel gives the wrong reason when no wallet is connected on a refunding market, and highlights the wrong button.**

- Repro: with no injected wallet, open refunding market 1 (`#/market?id=1`) or 6.
- Expected: both buttons are disabled with "Connect a wallet first". Refund is the highlighted action.
- Actual: the reason reads "This market refunds instead; use Refund", but Refund is disabled too. Claim keeps the filled primary style, Refund the outline style. (`shots/market1-1440.png`)
- Fix: check for no wallet or the wrong chain before checking the market state in the reason function. Make Refund the primary button when status is `refunding`.

| ID | Severity | Owner |
|---|---|---|
| D-06 | Low | dashboard |

**Not-found market pages offer "Try again".**

- Repro: open `#/market?id=99` or `#/market?id=abc`.
- Expected: "No market 99" or "No market id in the address", with a link back to Markets and no retry.
- Actual: "Could not read this. Not found. Market not found." with a **Try again** link that cannot help. The id=abc version also has a Try again link. (`shots/market99-1440.png`, `shots/marketbad-1440.png`)
- Fix: treat HTTP 404 and a bad id as final states with no retry, and drop the doubled wording.

| ID | Severity | Owner |
|---|---|---|
| D-07 | Low | dashboard |

**"Back to site" loops back into the app in `vite dev`.**

- Repro: open `http://localhost:5174/app/`, click "Back to site" (`href="/"`).
- Expected: the landing page.
- Actual: Vite answers `/` with `302 /app/`, so the click returns to the app. It works under `scripts/serve.mjs` (8093 → `/`). Through `scripts/dev.sh` it depends on the user having come in via 8080.
- Fix: in dev, set the link from an env value (e.g. `VITE_SITE_URL`, which dev.sh sets to `http://localhost:$WEB_PORT/`). Otherwise leave as is and document it.

| ID | Severity | Owner |
|---|---|---|
| D-08 | Low | dashboard |

**Copy: the No side reads "Fewer than 1 leave" when K = 1.** Every live market is K=1, so every stake panel shows it (`shots/open-market0-1440.png`). Fix: when K = 1, say "Nobody leaves". Otherwise "Fewer than K leave".

### Server

| ID | Severity | Owner |
|---|---|---|
| S-01 | Low | server |

**Market id parsing accepts non-decimal forms.**

- Repro: `curl localhost:8798/api/markets/0x1`
- Expected: 404, as for `1.5` and `-1`.
- Actual: 200 with market 1 (`Number("0x1") === 1`). `1e0` and `" 1"` resolve the same way, on `/answer` too.
- Fix: `if (!/^\d+$/.test(c.req.param("id"))) return 404` in `src/api/app.ts` (both routes).

| ID | Severity | Owner |
|---|---|---|
| S-02 | Info | server |

**The answer JSON has only the wall-clock read time.** In a warped local run the stored answer for market 0 says `"readAt": "2026-12-16T06:11:00Z"` and `"closesAt": "2026-12-23T06:07:49Z"`, so the answer looks like it was read before close. This is only a time-warp artifact, but the answer is the demo's centrepiece. Suggest also recording the chain block number and timestamp at proposal (e.g. `"chainTime"`) in the answer bytes. Changing the bytes changes the hashes, so do it before any public deployment.

| ID | Severity | Owner |
|---|---|---|
| S-03 | Info | server |

`/api/markets?status=open` keeps returning markets whose `closesAt` (and even `closesAt + 7 d`) has passed, because it mirrors chain status. That is correct against BUILD.md. The dashboard has to use `closesAt` against chain time (see D-01).

### Web

| ID | Severity | Owner |
|---|---|---|
| W-01 | Low | web |

**`og:image` is relative (`content="/og.png"`).** Most link-preview scrapers (Slack, LinkedIn, Facebook) need an absolute URL, so previews show no image. `/og.png` itself serves 200. Fix: write the absolute public origin into `og:image` at build time, once a host exists.

| ID | Severity | Owner |
|---|---|---|
| W-02 | Info | web/root |

The landing links to `/app/` (5 times) and `/app/#/rules` (twice). They **404 when `web/` is served on its own** (static server on 8091). They work on the intended single origin (`scripts/serve.mjs` on 8093: `/app` 301 → `/app/` 200, deep links fall back to `index.html`, `/api/health` is proxied). This is expected; a note in the README "Run" section would stop people opening `web/index.html` directly.

### Root / process

| ID | Severity | Owner |
|---|---|---|
| R-01 | Info | root |

- Vite's command lock refuses a second dev server for the same project ("Found another Vite dev process … Pass --bypass-lock"), so a QA or dev run on its own port fails unless `--bypass-lock` is passed. `scripts/dev.sh` does not pass it.
- The QA port 8788 was held by `dashboard/e2e/fixture-server.mjs` from another agent; QA used 8798 instead.

### Contracts

None found. Every contract path below behaved exactly as `contracts/README.md` and `AUDIT.md` describe.

## Passed

API (`check.py`, run at open, after settlement and after expiry, every time "ALL OK"):

- `/api/health`, `/api/config`, `/api/candidates` (24 live candidates, all fixed K = 1, W = 168 h, none of them a thesis with an active market), `/api/replay` (fixed-K `rows`, `question`, `shareBased`, `survivorship`) and `/api/markets` for `all|open|proposed|settled` match the types in BUILD.md. `/api/markets/:id` matches for ids 0 to 11.
- The status filters are exact (proposed includes challenged, settled includes refunding). `?status=bogus` gives 400. An unknown id, `-1` or `1.5` gives 404. A missing answer gives 404. Unknown routes and POST give 404 JSON. (The 503 returned before a deployment exists was not exercised.)
- CORS allows `http://localhost:5174` (GET, OPTIONS) and sends no allow-origin header for a foreign origin.
- No x.com or twitter.com in any API body, stored answer or the landing HTML.
- `reasonsHash` on chain equals `keccak256(JSON.stringify(reasons))` from the API for every market.

Server jobs on live Centaur data:

- On start the opener opened 3 markets: theses 7237, 7251 and 1344, each "K=1 of N within 168h, base rate 46.4% (n=317)". `closesAt` is chain time plus 7 days. The agent posted estimates of 46%, 51% and 46% with 3 plain reasons. On later starts it opened further theses (884, 573, 860, 605, 575, 583), skipping the ones with active markets.
- The proposer proposed each market within 30 s of `closesAt`.
- Markets past `closesAt + 7 d` with no proposal were logged and skipped ("past the 7 day resolve timeout; not retrying (anyone can call expire(N))"). No reverting transactions, no retry loop.
- The responder confirmed a challenge within 5 s of it ("fresh read no … confirmed"). Past `challengeEndsAt + 7 d` it skipped the challenged market with the same message.
- `/api/markets/:id/answer` returned `application/json` bytes whose keccak256 equals the on-chain `answerHash` for markets 0 to 5, byte-identical to `DATA_DIR/answers/<id>.json`. The dashboard's in-browser "Check the answer" showed "Match … keccak256 of 6,598 bytes" on both 5174 and the single origin.

On chain (anvil default accounts 1 to 6, everything checked to the wei):

- Faucet gives 1,000. A second faucet call within 24 h reverts.
- The wallet cap holds per market across both sides: 60 yes + 40 no went through, the 101st token reverted.
- Market 0 (yes 100, no 165, NO won, a challenge from account 3 was confirmed): payouts were exactly `stake + floor(stake × 98 / 165)`, and the last claimer got the remainder. Double claims, losers claiming and refunds on a settled market reverted. The challenger's bond went to `feePool` (2 fee + 10 bond = 12).
- Market 2 (yes 10, no 50, NO won): 33 → 39.468 and 17 → 20.332 (the remainder). feePool became 12.2.
- Market 1 (yes only, NO proposed): status Refunding with outcome kept as `no` (BUILD.md). Claim reverted, refund paid 30, a second refund reverted.
- Expiry, unanswered challenge (market 4): with the server stopped, account 3 challenged, then the chain was warped past `challengeEndsAt + 7 d`. `refund` expired the market lazily: `Expired(4)`, both stakers got 20 back, the challenger got the 10 bond back. API: `refunding` / `invalid`.
- Expiry, no proposal (market 6): `expire(6)` from an account with no stake succeeded. A second `expire` reverted. Refunds of 7 and 3 were paid and claim reverted. `expire` on a settled market (0), a proposed market (3) and an open market not yet past the timeout (9) all reverted. API: `refunding` / `invalid`.
- After all of this the contract held exactly feePool (12.2) plus the one unclaimed 5-token stake on market 3.

Dashboard (every page at 1440 and 390, no console errors or warnings, no horizontal overflow at either width):

- Markets: open and waiting tabs with counts, empty state, cards. Pools, estimates and holders matched the API on every card.
- Market detail in each state: open, proposed, challenged, settled, refunding and expired.
- Results cards: "62% of 265 staked test tokens were on the right side", "83% of 60", "Nobody staked on that side, so 30 test tokens went back to stakers", "No result: everyone refunded" for both expired markets.
- How it settles: limits match the contract (100, 5,000, 10 bond, 2%, 2 min 0 s window).
- Wallet with no injected wallet: "No browser wallet found…", with network, faucet and stakes disabled and "Connect a wallet first" shown under each.
- `dashboard` `tsc --noEmit` is clean and `server` `tsc -p tsconfig.check.json` is clean.

Landing:

- `web/` renders at 1440 and 390 (sections reveal on scroll). No broken images, no console errors. In-page anchors (`#workflow`, `#oversight`, `#performance`, `#value`, `#main`) all exist, and every static asset returns 200.
- On the single origin (8093): "Open the app" leads to a working app fed through `/api`, "Back to site" returns to `/`, and the answer check matches.

## Status

Updated 16 Dec 2026 after the fixes. Re-run: dashboard 104/104, server unit 60/60, live Centaur 7/7, `make e2e` 14/0/0, `make check-links` ok, `make preview` smoke (`/`, `/app/`, `/api/health`) 200. Details in [TESTING.md](TESTING.md).

| ID | Status | Commit |
|---|---|---|
| D-01 | Fixed: a chain-time clock (offset from the latest block, refreshed every 15 s and after each receipt) drives countdowns, tabs and buttons | `0c68a1c` |
| D-02 | Fixed: markets with no proposal past the timeout say so and offer Release stakes or Refund | `5eaab96` |
| D-03 | Fixed: rows marked In band, Outside band or Too few cases; "Used" only when the API names the row | `c8f1eae` |
| D-04 | Fixed: builds fall back to the same origin; `dist` contains no `localhost` | `c93c87a` |
| D-05 | Fixed: the wallet is checked first; Refund is the main button when a market refunds | `27ddeb2` |
| D-06 | Fixed: "No market with that id." with a link to Markets, no retry | `30d4efc` |
| D-07 | Fixed: Back to site uses `VITE_SITE_URL` in dev and `/` in builds | `dd15550` |
| D-08 | Fixed: K=1 reads "No one leaves" / "At least 1 leaves"; plurals agree | `37ed353` |
| S-01 | Fixed: both market routes accept `/^\d+$/` only; `0x0`, `0e0`, `+0`, `" 0"` give 404 (new test fails before, passes after) | `0e9bcb9` |
| S-02 | Fixed: each answer stores `chainId`, `lastCall`, wall-clock `readAt` and `readBlock: { number, timestamp, time }` (chain head at read time); the hash still covers the stored bytes; BUILD.md, unit tests and the e2e answer step updated. The dashboard check hashes raw bytes, so it is unaffected | `43f0ff8` |
| S-03 | No server change: correct per BUILD.md; handled by D-01 | |
| W-01 | Fixed: `PUBLIC_SITE_URL` makes `scripts/serve.mjs` rewrite `og:image` to an absolute URL and add `og:url`; unset, `web/` is served byte for byte (`/og.png`). `web/` files unchanged | `fbd76cb` |
| W-02 | Documented: README says to open the landing through a server, not from disk | `06afa6c` |
| R-01 | Fixed: `scripts/dev.sh` moves to the next free port, and passes `--bypass-lock` when a live Vite dev server for `dashboard/` holds the lock (`DASH_BYPASS_LOCK=0/1` to override); also sets `VITE_SITE_URL` for D-07 | `06afa6c` |
