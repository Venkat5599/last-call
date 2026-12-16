# Build spec

The contract, the server API and the dashboard are built in parallel against this file. If a part must change, change this file in the same commit.

## Layout

| Folder | What | Stack |
|---|---|---|
| `contracts/` | `LastCall.sol`, `TestToken.sol`, tests, deploy script | Foundry (`~/.foundry/bin`), solc 0.8.30, forge-std |
| `server/` | Centaur reads, market opener, estimate agent, proposer, challenge responder, HTTP API | Node 22+, TypeScript, Hono, viem, vitest |
| `web/` | Landing page (static) | Exported static site, text only |
| `dashboard/` | The app | Vite, React, TypeScript, Tailwind, viem |

Chains: local `anvil` (chain id 31337) for development and end-to-end tests; Base Sepolia (chain id 84532) for the public deploy. Test tokens only, never real money.

No links to X (x.com or twitter.com) anywhere: not in the UI, docs, or API output. Trader names are shown as text.

## Centaur facts this build relies on (checked live, 15 Dec 2026)

- Header `x-api-key`, base `https://api.centaur.io/v2`. Free key: 1,000 requests per hour. Server only.
- `GET /theses?limit=50` returns `data.theses[]` with `id, assetId, kind, side ("long"|"short"), title, statement, horizon, mustBeTrue, wrongIf, status, backerCount, end, debate {crux, counterpartIds}`.
- `GET /theses/{id}?backerLimit=50` returns `data.thesis`, `data.contextNote {text, checkedAt, citations[] {title,url,publishedOn}}`, and `data.backers {total, items[]}`. Each item: `traderId, traderName, holding (null or {direction, ...}), reasons[]`.
- A backer is a **holder** when `holding?.direction === thesis.side`.
- In a sample of 25 live theses, 18 had `backers.total <= 50` and at least 6 holders.
- `/events` and `/positions` look back 90 days at most. `/events?types=open,close&traderIds=&assetIds=&startTime=` plus `/positions/open` rebuilds who held what, exactly.
- Asset ids are not permanent; store the thesis id.
- Unknown query params return 422 with `error.details`.
- Ended theses (checked live, 16 Dec 2026): `GET /theses` serves running theses only; `status=invalidated|target_hit|expired|played_out` answer 200 with 0 rows. An ended thesis is still readable at `/theses/{id}`: `status` is the end (`invalidated`, `expired`, ...), `end = { at, reason, reasonId, silenceDays, check? }` with `reason` equal to the status, and `firstVoicedAt` is set. `reason: "invalidated"` is "proven wrong". In a sample of 150 random ids, 76 were 404 (deleted) and 4 were merged.

## Market kinds

### Backers market (kind 0), the main product

Question: "Will at least K of the N holders close their position within W?" K is a fixed number (1, 2 or 3), not a share of N. The question text gives W in days from 48 hours up ("within 7 days"), in hours below that.

- Opens only when `backers.total <= 50` (one full page, exact count) and N >= 6.
- K and W are set at open from the replay's fixed-K table (below). The opener takes the usable rows (sample >= 20) with a "yes" rate between 30% and 70% and 1 <= K <= N - 1, and picks the shortest window; a tie goes to the rate closest to 50%, then the smaller K. If no row qualifies, the thesis gets no market.
- Measured today (replay of 16 Dec 2026): K = 1 within 168 hours (7 days), 46.4% of 317 past windows. Longer rows in the band: K = 1 or 2 within 14 days, K = 2 or 3 within 30 days. Backers markets therefore run about a week, and up to 30 days if the shorter rows drop out of the band.
- At close: re-read the thesis; count how many of the opening holders (by traderId) no longer hold on the thesis side. YES if that count >= K.

### Reason market (kind 1)

Question: "Will this reason be proven wrong within N days?", shown with the thesis's `wrongIf` line (`wrongIf` on `MarketView`).

- Opens only on a thesis that is `active` with `end` null, has at least 6 backers (`backers.total`), a concrete `wrongIf` (at least 6 words and 30 characters, not a placeholder) and no open market of either kind. At most 2 per opener run (`MAX_REASON_OPEN_PER_RUN`), after the Backers markets.
- N comes from the Reason replay (below): the shortest of 7, 14 and 30 days whose row for the thesis's horizon (`structural` or `swing`) is usable (sample >= 20) with a rate between 30% and 70%. `closesAt = now + N days`, `openingHolders = threshold = 0`. If no row qualifies, no Reason market opens; the opener logs why and `/api/replay` (`reason.used: false`, `reason.notes`) says so.
- **Measured today: no row qualifies, so no Reason markets open.** Theses are almost never proven wrong within a month (table below).
- Estimate agent: starts from that row's rate; +5 points per backer who closed on the thesis side in the last 24 h (at most 3), +5 when the opposing theses have at least half as many backers; clamp 1..99; up to 3 sentences, numbers-checked like Backers.
- At close (the proposer, from a fresh read at or after `closesAt`): YES if `end.reason` is `invalidated` with `end.at` before `closesAt`; NO if still running at `closesAt` (no `end`, or `end.at` at or after `closesAt`) or ended any other way before it; INVALID (refund) if the thesis was deleted (404) or merged (`thesisId !== requestedId`), or ended with no date.
- No webhooks: the Reason watcher polls the thesis of every open Reason market every 10 minutes (`REASON_WATCH_INTERVAL_MIN`) and records the first end it sees (`thesisEnded` on `MarketView`). It never proposes; the contract only accepts `propose` at or after `closesAt`.

## Replay (published, good or bad)

`server/src/replay.ts`, output `server/data/replay.json`, served at `GET /api/replay`.
For live theses with <= 50 backers, rebuild each holder's open/close history over the last 90 days from `/events` and `/positions/open`. Windows W: 24, 72, 168, 336 and 720 hours (1, 3, 7, 14 and 30 days). Start times step by W, so windows of one thesis do not overlap; starts with fewer than 6 holders are skipped.

- **Main table (used):** fixed K in {1, 2, 3}. How often did at least K of the holders at a start time close within W? The opener picks (K, W) from it and the estimate agent starts from that row's rate.
- **Secondary table `shareBased` (not used):** K as a share of N in {1/4, 1/3, 1/2}. Kept for the record: no usable row is in the 30-70% band below 30 days (half of holders leaving within 24 hours: 0 of 2,330 windows).
- **Survivorship:** holders are counted among today's backers only; traders who stopped backing before today are missing. The note is in `replay.json` (`survivorship`) and `GET /api/replay`.

Never invent a rate; if the sample is under 20, say so and do not use it.

| W | K = 1 | K = 2 | K = 3 | sample |
|---|---|---|---|---|
| 24 h | 10.2% | 0.5% | 0% | 2,330 |
| 72 h (3 days) | 26.1% | 3.5% | 0.3% | 769 |
| 168 h (7 days) | **46.4%** | 17.0% | 3.2% | 317 |
| 336 h (14 days) | 66.7% | 31.4% | 15.1% | 159 |
| 720 h (30 days) | 83.0% | 64.2% | 39.6% | 53 |

Bold: the row the opener uses today. Source: `server/data/replay.json`, generated 16 Dec 2026 from fresh reads (110 requests), 54 theses, 88 days (19 Sep to 16 Dec 2026), holdings rebuild matched 54 of 54, 0 anomalies.

### Reason replay (`reason` in `replay.json`, `npm run replay:reason`)

The list does not serve ended theses, so the replay reads a seeded random sample of 150 thesis ids (1 to the highest live id, 8,906) with `/theses/{id}`. For each thesis with 6+ backers, start times step by W (7, 14, 30 days) from `firstVoicedAt` while it is still running and the window is fully in the past; a window is yes when the thesis was proven wrong inside it. Rows by horizon; usable at 20+ windows.

| W | all (6+ backers) | structural | swing |
|---|---|---|---|
| 7 days | 1.3% (1 of 79) | 0% (0 of 39) | 4.0% (1 of 25) |
| 14 days | 2.6% (1 of 38) | 0% (0 of 19, unusable) | 8.3% (1 of 12, unusable) |
| 30 days | 5.9% (1 of 17, unusable) | 0% (0 of 8, unusable) | 16.7% (1 of 6, unusable) |

No row is in the 30-70% band, so no Reason market opens. Source: generated 16 Dec 2026, 225 requests over two runs (deleted ids were not cached on the first run; they are now). Of 150 ids: 70 found, 76 deleted (404), 4 merged; of the 70: 52 running, 17 expired, 1 invalidated. Only 6 had 6+ backers (3 structural, 2 swing, 1 none), so the table rests on 6 theses and 1 proven-wrong ending. For the record, over all 70 theses whatever their backer count: 1 of 584 windows (0.2%) within 7 days, 1 of 120 (0.8%) within 30 days (`rowsAnyBackers`, not used). Deleted theses cannot be read and may hide endings.

## Contract: `LastCall.sol`

Roles set in the constructor: `opener`, `agent`, `proposer`, `owner`. Stake token: `TestToken` (ERC20, 18 decimals, public `faucet()` minting 1,000 tokens to the caller once per 24 h).

```solidity
enum Kind { Backers, Reason }
enum Outcome { None, Yes, No, Invalid }
enum Status { Open, Proposed, Challenged, Settled, Refunding }

struct Market {
  uint64 thesisId; Kind kind;
  uint32 openingHolders; uint32 threshold;   // Backers: N and K; Reason: 0, 0
  uint64 closesAt;                            // unix seconds
  uint16 estimateBps;                         // 0..10000, agent's estimate of YES
  uint256 yesPool; uint256 noPool;
  Status status; Outcome proposed;
  bytes32 answerHash; uint64 challengeEndsAt; address challenger;
}

function openMarket(uint64 thesisId, Kind kind, uint32 openingHolders, uint32 threshold, uint64 closesAt) external returns (uint256 marketId); // onlyOpener
function postEstimate(uint256 marketId, uint16 bps, bytes32 reasonsHash) external;          // onlyAgent, while Open
function stake(uint256 marketId, bool yes, uint256 amount) external;                        // anyone, while Open and now < closesAt, not paused
function propose(uint256 marketId, Outcome outcome, bytes32 answerHash, string calldata answerUri) external; // onlyProposer, now >= closesAt, once
function challenge(uint256 marketId) external;                                              // anyone, posts CHALLENGE_BOND, Proposed and now < challengeEndsAt
function resolveChallenge(uint256 marketId, bool confirmed) external;                       // onlyProposer, Challenged
function claim(uint256 marketId) external;                                                  // winners, Settled (or Proposed past window -> settles first)
function refund(uint256 marketId) external;                                                 // stakers, Refunding or Outcome.Invalid
function pause() external; function unpause() external;                                     // onlyOwner; pause makes Open markets refundable
function markets(uint256) external view returns (Market memory);
function stakeOf(uint256 marketId, address who) external view returns (uint256 yes, uint256 no);
function marketCount() external view returns (uint256);
```

Additions in the built contract (nothing above was renamed):

- `function settle(uint256 marketId) external;` anyone, `Proposed` and window passed. Same settlement `claim`/`refund` run first; lets a market show as settled before anyone claims.
- Views: `feePool()`, `paused()`, `claimed(id, who)`, `payouts(id)`, plus the role and constant getters. `TestToken.nextFaucetAt(address)` and `lastFaucetAt(address)`.
- Market ids start at 0.
- `MAX_STAKE_PER_WALLET` counts both sides of one market together. `MAX_POOL` applies to each side (yes pool, no pool).
- While paused, `openMarket` and `propose` revert too, so a pause cannot be cut short by a proposal. Claims, refunds, challenges and `resolveChallenge` still work.
- If the winning pool is 0 the market goes to `Refunding`. `Outcome.Invalid` settles with status `Settled` and stakers use `refund`.
- Errors are custom errors (see `contracts/abi/LastCall.json`).
- Timeout escape (added after the audit, additive only): `function expire(uint256 marketId) external;` anyone, also works while paused. `RESOLVE_TIMEOUT = 7 days`. A market still `Open` (no proposal) at `closesAt + RESOLVE_TIMEOUT`, or still `Challenged` at `challengeEndsAt + RESOLVE_TIMEOUT`, moves to `Refunding` and emits `Expired(id)`; a challenger gets the bond back with no reward. `refund` does this on its own, so stakers can just call `refund`. From those times on, `propose` and `resolveChallenge` revert `TooLate()`. `expire` on anything else reverts `NotExpirable()`.
- `postEstimate` reverts `MarketClosed()` once `now >= closesAt`.
- The constructor rejects a challenge window above `MAX_CHALLENGE_WINDOW = 30 days` (`ZeroWindow()`).

Constants (design limits, may be constructor args): `MAX_STAKE_PER_WALLET = 100e18`, `MAX_POOL = 5_000e18`, `CHALLENGE_WINDOW = 2 hours` (constructor arg so tests and the demo can use minutes), `CHALLENGE_BOND = 10e18`, `FEE_BPS = 200`.

Settlement: parimutuel. Winners share `losingPool - fee` pro rata on top of their stake. If the winning pool is 0, everyone is refunded. Challenge confirmed: bond goes to the fee pool, market settles with the proposed outcome. Challenge upheld (`confirmed = false`): market goes to Refunding, challenger gets the bond back plus a reward of up to the fee pool balance (capped at `CHALLENGE_BOND`).

Events: `MarketOpened(id, thesisId, kind, openingHolders, threshold, closesAt)`, `EstimatePosted(id, bps, reasonsHash)`, `Staked(id, who, yes, amount)`, `Proposed(id, outcome, answerHash, answerUri, challengeEndsAt)`, `Challenged(id, challenger)`, `ChallengeResolved(id, confirmed)`, `Settled(id, outcome)`, `Claimed(id, who, amount)`, `Refunded(id, who, amount)`, `Paused()`, `Unpaused()`.

Deploy output: `contracts/deployments/<chainId>.json` = `{ chainId, lastCall, token, opener, agent, proposer, owner, blockNumber }`. The ABI is exported to `contracts/abi/LastCall.json` and `contracts/abi/TestToken.json`.

## Server HTTP API (port 8787, JSON, CORS for the dashboard origin)

| Route | Returns |
|---|---|
| `GET /api/health` | `{ ok, chainId, lastCall, centaur: "ok"|"error", lastOpenRun, lastProposeRun, lastWatchRun }` |
| `GET /api/config` | `{ chainId, rpcUrl, lastCall, token, challengeWindowSec }` |
| `GET /api/markets?status=open|proposed|settled|all` | `MarketView[]` |
| `GET /api/markets/:id` | `MarketDetail` |
| `GET /api/markets/:id/answer` | The exact stored Centaur answer JSON whose keccak256 is `answerHash` |
| `GET /api/candidates` | Theses eligible for a Backers market now, with N, the chosen (K, W) and base rate |
| `GET /api/replay` | The replay table |

```ts
type MarketView = {
  id: number; thesisId: number; kind: "backers" | "reason";
  asset: string;                 // resolved name, e.g. "NVIDIA"
  title: string; side: "long" | "short";
  question: string;              // plain sentence, e.g. "Will at least 1 of the 19 holders close their position within 7 days?"
  openingHolders: number; threshold: number; closesAt: string;   // ISO
  holdersNow: number | null;     // live count of opening holders still holding (Backers), null if unknown
  estimate: { pct: number; reasons: string[] } | null;
  pool: { yes: string; no: string };   // token amounts as decimal strings
  status: "open" | "proposed" | "challenged" | "settled" | "refunding";
  outcome: "yes" | "no" | "invalid" | null;
  challengeEndsAt: string | null;
};
type MarketDetail = MarketView & {
  statement: string; wrongIf: string; mustBeTrue: string; crux: string | null;
  holders: { traderId: number; name: string; stillHolding: boolean | null }[];
  context: { text: string; citations: { title: string; url: string; publishedOn: string }[] } | null; // drop any x.com/twitter.com citation
  proposal: { outcome: string; answerHash: string; answerUri: string } | null;
  baseRate: { pct: number; sample: number } | null;
};
```

Additions pinned by the built server (nothing above was renamed):

```ts
type Candidate = {                 // GET /api/candidates
  thesisId: number; title: string; asset: string; side: "long" | "short";
  backers: number; holders: number;               // backers.total and N
  k: number; windowHours: number;                 // fixed K from the replay's main table
  baseRate: { pct: number; sample: number };
};
type ReplayFile = {                // GET /api/replay
  generatedAt: string; window: { start: string; end: string; days: number };
  question: string;                // "Will at least K of the N holders close their position within W?"
  method: string[]; notes: string[]; requests: number;
  theses: { considered: number; used: number; rebuildChecked: number; rebuildMatched: number; anomalies: number };
  rows: { windowHours: 24 | 72 | 168 | 336 | 720; k: 1 | 2 | 3; yes: number; sample: number;
          yesPct: number | null;   // published even when unusable; null only when sample is 0
          usable: boolean }[];     // sample >= 20; unusable rows are never used
  shareBased: { question: string; used: false; note: string;
                rows: { windowHours: number; share: "1/4" | "1/3" | "1/2"; yes: number; sample: number; yesPct: number | null; usable: boolean }[] };
  survivorship: string;            // holders are counted among today's backers only
  reason?: {                       // Reason replay (npm run replay:reason); absent until it runs
    generatedAt: string; question: string; used: boolean;   // used: some horizon has a window
    method: string[]; notes: string[]; requests: number;
    sample: { idRange: { min: number; max: number }; idsRead: number; found: number; notFound: number; merged: number;
              used: number; usedWith6Backers: number; byStatus: Record<string, number>; byEndReason: Record<string, number>;
              byHorizon: Record<string, number>; examples: Record<string, number[]> };
    rows: { group: "all" | "structural" | "swing"; windowDays: 7 | 14 | 30; yes: number; sample: number; theses: number;
            yesPct: number | null; usable: boolean; inBand: boolean }[];   // 6+ backers; the opener uses these
    rowsAnyBackers: (same row type)[];                                    // every sampled thesis; not used
    choice: Record<"structural" | "swing", { windowDays: number; baseRate: { pct: number; sample: number } } | null>;
  };
};
// Added to MarketView for Reason markets only (Backers markets do not carry these keys):
//   wrongIf: string | null;   the wrongIf line recorded at open
//   thesisEnded: { reason: string; endedAt: string | null; seenAt: string } | null;   seen by the watcher before close
// A Reason market's question reads "Will this reason be proven wrong within N days?".
```

- `status` filter: `proposed` includes `challenged`; `settled` includes `refunding`. Unknown values are a 400.
- `outcome`: the proposed outcome. A `refunding` market shows `"invalid"` when a challenge was upheld or it was paused before a proposal; refunded only because the winning pool was empty, it keeps its outcome; expired by the timeout (`Expired` event), it shows `"invalid"`.
- `publishedOn` is `""` when Centaur sends `null` (seen live).
- `/api/config` and `/api/markets/:id` answer 503 until a deployment file exists; `/api/markets` answers `[]`.
- `/api/markets/:id/answer` answers 409 if the stored bytes do not hash to the `answerHash` on chain.
- `reasonsHash = keccak256(utf8(JSON.stringify(reasons)))`.

## Server jobs

- **Opener** (every 30 min, and once a few seconds after start): pick up to 3 eligible theses with no open market, choose (K, W) from the replay's fixed-K table, call `openMarket` with `closesAt = now + W`, then the agent posts an estimate. Then, on the same fresh list, up to 2 Reason markets (kind 1) as described under "Reason market"; with no usable Reason window it reads nothing more and logs why.
- **Reason watcher** (every 10 min): fresh read of the thesis of each open Reason market before `closesAt`; the first end, deletion or merge it sees is stored in `server/data/state/jobs.json` (`reasonWatch`) and shown as `thesisEnded`. It does not propose.
- **Estimate agent:** starts from the replay base rate of the chosen (K, W) row; adjusts with plain rules (holders who closed in the last 24 h, opposing thesis backer count, thesis importance trend). Writes up to 3 short sentences naming the inputs. Posts `bps` and `keccak256(reasons)`. No model decides outcomes; a language model may only reword the sentences, and every number in the reworded text must appear in the inputs.
- **Proposer** (every 5 min): for markets past `closesAt`, read Centaur fresh, build the answer JSON (thesis id, chain context, read time, holders list with each holding, computed outcome), store it under `server/data/answers/<id>.json`, call `propose` with its keccak256. A Reason answer stores, besides the same chain context, `rule`, `thesis { id, status, end (Centaur's full end object), title, wrongIf, horizon }`, `mergedInto`, `ended { reason, at }`, `outcome` and a `note`. The chain context is `chainId`, `lastCall` (the contract address), `readAt` (the server's wall clock) and `readBlock: { number, timestamp, time }`, the chain head read just before Centaur (block number, block timestamp in unix seconds and ISO). `closesAt` and the windows follow chain time, so on a time-warped local chain compare `closesAt` with `readBlock.time`, not with `readAt`. The hash covers the stored bytes exactly, so these fields are covered too. If Centaur is unreachable, retry for 1 hour, then propose `Invalid`. Never propose from a cached answer. From `closesAt + RESOLVE_TIMEOUT` (7 days) `propose` reverts `TooLate`; the proposer stops retrying, logs once, and leaves the market to `expire()`.
- **Challenge responder:** on `Challenged`, re-read Centaur, recompute; call `resolveChallenge(id, sameOutcome)`. It stops at `challengeEndsAt + RESOLVE_TIMEOUT` for the same reason.
- The event index records `Expired`; an expired market shows outcome `"invalid"`.
- State lives on chain plus `server/data/`. The server rebuilds its view from contract events on start.

## Dashboard pages

Markets (open, with question, holders now vs opening, estimate, pool split, countdown) · Market detail (thesis, wrong-if line, crux, holders list, stake panel, proposal + challenge panel, "check the answer" that fetches `/api/markets/:id/answer`, hashes it in the browser and compares with the chain) · Results (settled and refunded, with a share card) · How it settles (rules, replay table) · Wallet (connect an injected wallet, add the chain, faucet test tokens, my stakes, claim and refund).
