# Verifier: check every proposal yourself

`verifier/` is a small command-line watchtower. Anyone can run it with **their own Centaur key** and,
if they want it to act, **their own wallet**. It checks every proposed result on chain and challenges
the wrong ones inside the challenge window.

## Why it exists

Last Call has one proposer key. After a market closes, the server reads Centaur, stores the answer,
and proposes the outcome together with `keccak256(answer)`. During the challenge window anyone can
post a bond and challenge. The proposer key then answers the challenge after a fresh read.

The gap: the proposal and the fresh read after a challenge both come from our server. If the
server is wrong, hacked or dishonest, nobody else would notice unless they repeat the work.

The verifier repeats the work without our server's judgement:

1. It reads `MarketOpened` and `Proposed` events from the chain (your RPC, the deployment file).
2. For each proposed market it fetches the stored answer from the public API
   (`/api/markets/:id/answer`) and checks `keccak256(bytes) == answerHash` on chain. It also checks
   that the answer names this market, this chain and contract, and the same outcome as the chain.
3. It works out the outcome again from Centaur with your key:
   - **Backers**: who held the thesis side at `closesAt`, rebuilt from `/events` + `/positions/open`
     (close with no open in the window = held from before; open now = never closed). YES when at
     least K of the opening holders no longer held at close.
   - **Reason**: the thesis end state. YES if it ended as proven wrong (`invalidated`) before
     `closesAt`; NO if it was still running or ended another way or after close; INVALID if the
     thesis was deleted, merged, or ended with no date.
   The rules are copied from `server/src/core` into `verifier/src/core.ts` (the verifier does not
   import the server, so it runs from this folder alone).
4. If the hash does not match, or your outcome differs from the proposal, it prints why. With
   `--challenge` and a funded `VERIFIER_PRIVATE_KEY` it sends `approve(bond)` (only when the
   allowance is short) and `challenge(id)`, if the window is still open. The call is simulated first,
   so a closed window fails before any gas is spent.

It never sends anything without `--challenge`. A Centaur or API failure on your side is reported as
`error` and retried on the next pass; it never counts as a disagreement and never spends a bond.

## Run it

```bash
cd verifier && npm ci && cd ..

# one pass, dry run (nothing is sent)
CENTAUR_API_KEY=your-own-key \
  npx tsx verifier/src/cli.ts check \
    --rpc https://sepolia.base.org \
    --deployment contracts/deployments/84532.json \
    --api https://your-last-call-host

# keep watching every 5 minutes and challenge wrong proposals
CENTAUR_API_KEY=your-own-key VERIFIER_PRIVATE_KEY=0x... \
  npx tsx verifier/src/cli.ts watch --interval-min 5 --challenge \
    --rpc https://sepolia.base.org \
    --deployment contracts/deployments/84532.json \
    --api https://your-last-call-host
```

The wallet needs the challenge bond (`CHALLENGE_BOND`, 10 test tokens) and a little ETH for gas.
Keys can also come from a dotenv file with `--env-file FILE`; they are never printed.

| Option | Meaning |
|---|---|
| `--rpc URL` | JSON-RPC of the chain |
| `--deployment FILE` | `chainId`, `lastCall`, `token`, optional `blockNumber` (first block to scan) |
| `--api URL` | API origin. Without it the `answerUri` from the `Proposed` event is fetched |
| `--challenge` | send approve + challenge for disagreements in the window (default: dry run) |
| `--skip-hash-only` | do not spend a bond when only the hash is bad and the outcome agrees (see below) |
| `--all` | also recompute markets that are no longer Proposed (an audit; no action) |
| `--from-block N` | first block to scan |
| `--hourly-budget N` | Centaur requests per rolling hour, default 600 (a free key allows 1,000) |
| `--min-gap-ms N` | gap between Centaur requests, default 300 |
| `--interval-min N` | `watch` only: minutes between passes, default 5 |
| `--json` | rows as JSON |

`check` exits 1 when any market disagrees (useful in cron or CI), 0 otherwise. `watch` remembers
markets it already agreed with (same id, hash and status) and does not read Centaur for them again.

Output:

```
id  kind     status    proposed  independent  hash ok   verdict   action
--  -------  --------  --------  -----------  --------  --------  -------------------------------
0   backers  proposed  no        no           ok        agree     none
2   reason   proposed  yes       no           ok        disagree  CHALLENGED (tx 0x628922755b...)
3   reason   proposed  no        no           MISMATCH  disagree  CHALLENGED (tx 0x21f965de8d...)
  market 2: independent read: no (thesis still active); proposed yes
  market 3: server says its stored answer does not match the hash on chain (409)
```

A Backers check costs 3 Centaur requests (thesis, events, open positions); a Reason check costs 1.
Only markets in the Proposed state are read, unless `--all`.

## Local demo

`./verifier/scripts/demo-local.sh` runs the whole story on a throwaway chain (anvil on 8650, API on
8799, data in `verifier/.demo/`). It needs the same setup as `make e2e`.

1. The server opens a real Backers market from live Centaur data, the local clock is moved past
   close, and the server proposes. The verifier agrees.
2. Two Reason markets on the same thesis are proposed directly as the proposer role (anvil
   impersonation): one says YES while the thesis is still active (with an answer file that hashes
   correctly), one gives the right outcome but commits to a hash of other bytes. The verifier flags
   both, dry run first, then challenges both with a funded anvil test wallet.
3. The server's challenge responder re-reads: the wrong YES is **upheld** (the market refunds, the
   challenger gets the bond back); the hash-only one is **confirmed** (the bond goes to the fee pool).
4. `watch` runs two passes; the second reads nothing new from Centaur.

## What it can catch and what it cannot

It removes trust in **our proposer**. It does not remove trust in **Centaur's data**.

Catches:

- a proposed outcome that does not follow from Centaur's data under the published rules;
- a stored answer that does not hash to the committed `answerHash`, or is missing, or names another
  market, chain, contract or outcome;
- an INVALID proposal (for example "Centaur unreachable") when Centaur can in fact be read and gives
  YES or NO;
- an opening holders list whose size does not match `openingHolders` on chain (it then expects
  INVALID, which is what the server itself does in that case).

Cannot catch, or only warns about:

- **Wrong data at Centaur.** If Centaur's events or thesis status are wrong, the verifier agrees
  with a wrong result, exactly like the server would.
- **The opening holders list.** It comes from the proposer (the answer file, or the market detail).
  The verifier checks the count against the chain and checks, with the rebuild, that every listed
  trader held the side when the market opened; a failure there is printed as a warning, not
  challenged on its own. It cannot prove the list was the thesis's full backer page at open, so a
  proposer that hand-picked holders at open time would not be caught.
- **Disagreements at the edge of the data.** Centaur's `/events` looks back 90 days; a market opened
  more than 89 days before the check is rebuilt from what is left. Positions with an open event but
  no close and not open now are counted as held and reported as a warning.
- **A challenge is still answered by the proposer key.** The verifier makes a wrong result public and
  forces a response, but the contract lets the proposer resolve the challenge. A dishonest proposer
  could confirm its own wrong result; the challenge, the verifier's printed reasons and the
  on-chain answer hash are the public record of that. If the proposer stays silent, anyone can
  `expire` the market after 7 days and everyone is refunded.
- **Hash-only challenges lose the bond today.** The server's responder re-checks the outcome only. If
  the outcome is right but the answer commitment is bad, the challenge is confirmed and the bond is
  forfeited (seen in the demo). The verifier still challenges by default, so the bad commitment is
  on chain, but warns; pass `--skip-hash-only` to keep your bond.
- **Rule drift.** The rules are a copy. If the server's rules change and the copy does not, the
  verifier raises false alarms (or misses real ones). Keep `verifier/src/core.ts` in step with
  `server/src/core`.

## Tests

```bash
cd verifier && npm test        # vitest, no network: fakes for chain, API and Centaur
cd verifier && npx tsc -p tsconfig.json
```

Covered: matching proposals (Backers YES and NO, Reason YES), closes after `closesAt` not counting,
hash mismatch (bytes differ, 404, 409, answer contradicting the chain), outcome mismatch (Backers and
Reason), detail fallback and count mismatch, the opening-holder warning, window closed, dry run vs
`--challenge`, no key, too small a balance, `--skip-hash-only`, Centaur failures, skipping settled
markets, the watch memo, the rate limiter, the Centaur client paging, and the table.
