# Settlement rules

> Status: the proposal, challenge and payout rules below are built. There are no webhooks (they need a Centaur partner account): Reason markets are settled by polling. Reason markets are built but **none open today**, because the replay finds no window where a thesis is proven wrong 30-70% of the time (see below). Proposal and payout are checked end to end on a local chain; challenges are covered by the contract and server tests. See [TESTING.md](TESTING.md) and [BUILD.md](BUILD.md).

Every rule is fixed when the market opens, before the first stake.

## Backers markets

The question: "Will at least K of the N holders close their position within W?" K is a fixed small number (1, 2 or 3), not a share of N.

- **At open:** the market service reads the thesis with `backerLimit=50` and records which backers hold a position on the thesis's side (N, by trader id). Markets only open when `backers.total` fits in that page, and only when N is at least 6.
- **K and W:** taken from the replay of the last 88 days. Only rows with at least 20 past windows and a past "yes" rate between 30% and 70% are used, with 1 <= K <= N - 1; the shortest window wins. Today that is K = 1 within 7 days (46.4% of 317 past windows). Other rows in the band are 14 and 30 days, so a Backers market runs about a week, at most 30 days.
- **At close:** the same holders are checked again. A holder counts as closed if they no longer hold on that side.
- **Pays:** "yes" wins if at least K of the opening holders closed; otherwise "no" wins.
- **Caveat:** the replay counts only traders who still back the call today, so its rates can be biased.

## Reason markets

The question: "Will this reason be proven wrong within N days?", shown with the thesis's "wrong if" line.

- **At open:** only active theses with at least 6 backers, a concrete "wrong if" line and no other open market. N is 7, 14 or 30 days, taken from a replay of past thesis endings for the thesis's horizon: the shortest window with at least 20 past windows and a "proven wrong" rate between 30% and 70%.
- **Today no window qualifies, so no Reason market opens.** In the replay (16 Dec 2026, 150 sampled thesis ids, 6 theses with 6+ backers), a running thesis was proven wrong within 7 days in 1 of 79 windows (1.3%) and within 14 days in 1 of 38 (2.6%); 30 days had only 17 windows (5.9%, too few to use). Across all 70 sampled theses whatever their backers: 1 of 584 windows within 7 days. A market on it would be a near-certain "no". The table is in `server/data/replay.json` (`reason`) and at `/api/replay`.
- **At close:** the settlement service reads the thesis fresh, at or after the close time:

| Centaur's answer at close | Pays |
|---|---|
| Ended as proven wrong (`end.reason` "invalidated") before the close time | The "proven wrong" side (yes) |
| Still running at the close time (including proven wrong only after it) | The "survives" side (no) |
| Ended another way before the close time (expired, target hit, played out) | The "survives" side (no) |
| Thesis deleted or merged, or ended with no date | Everyone is refunded |

- **No webhooks:** every 10 minutes the service checks the thesis of each open Reason market and records the first end it sees (shown on the market). It cannot settle early: the contract accepts a proposal only from the close time on.

## Proposal and challenge (both kinds)

1. The settlement service proposes the outcome with a hash of the full Centaur answer and a link to the stored copy.
2. For 2 hours, anyone can challenge with a bond.
3. A challenge first checks the committed evidence: the stored answer must hash to the `answerHash` on chain. If it is missing or does not match, the proposal is invalid and the challenge is upheld (refund, bond back plus reward), whatever the outcome.
4. Otherwise the challenge triggers a fresh read from Centaur.
   - The fresh read disagrees: the market refunds everyone, and the challenger gets the bond back plus a reward from a fixed fee.
   - The fresh read agrees: the challenger loses the bond to the fee pool.
5. No successful challenge: winners claim their parimutuel share.

Anyone can fetch the stored answer, hash it, and check it against the chain.

## Payouts

Parimutuel: the losing side's stakes, minus a fixed fee that funds challenge rewards, are split among the winning side in proportion to what each staked. If nobody staked on the winning side, everyone is refunded.

## Edge cases

- **Proposal sent twice:** `propose` runs once per market; the second call reverts.
- **Thesis ends before the close time (Reason markets):** the 10-minute check records it and the market page shows it; the result is proposed at the close time. Stakes stay open until then (see RISKS.md).
- **Thesis deleted or merged:** refund.
- **Centaur unreachable at close:** retry for 1 hour; then refund. A result is never proposed from a cached or stale answer.
- **No proposal within 7 days of close, or a challenge unanswered for 7 days:** the contract refuses a late proposal or answer, anyone can call `expire`, and every stake is refunded. The market shows "invalid".
- **Reason reopened after settling:** the settled result stands; the reopen is shown on the market page.
- **Pause pressed:** open markets refund; settled markets are unaffected.
