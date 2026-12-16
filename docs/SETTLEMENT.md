# Settlement rules

> Status: the proposal, challenge and payout rules below are built. There are no webhooks yet (Reason markets are checked on the proposer's schedule). Proposal and payout are checked end to end on a local chain; challenges are covered by the contract and server tests. See [TESTING.md](TESTING.md) and [BUILD.md](BUILD.md).

Every rule is fixed when the market opens, before the first stake.

## Backers markets

The question: "Will at least K of the N holders close their position within W?" K is a fixed small number (1, 2 or 3), not a share of N.

- **At open:** the market service reads the thesis with `backerLimit=50` and records which backers hold a position on the thesis's side (N, by trader id). Markets only open when `backers.total` fits in that page, and only when N is at least 6.
- **K and W:** taken from the replay of the last 88 days. Only rows with at least 20 past windows and a past "yes" rate between 30% and 70% are used, with 1 <= K <= N - 1; the shortest window wins. Today that is K = 1 within 7 days (46.4% of 317 past windows). Other rows in the band are 14 and 30 days, so a Backers market runs about a week, at most 30 days.
- **At close:** the same holders are checked again. A holder counts as closed if they no longer hold on that side.
- **Pays:** "yes" wins if at least K of the opening holders closed; otherwise "no" wins.
- **Caveat:** the replay counts only traders who still back the call today, so its rates can be biased.

## Reason markets

| Centaur verdict | Pays |
|---|---|
| Proven wrong (`wrongIf` met) | The "proven wrong" side |
| Played out or target hit | The "survives" side |
| Expired with the reason still standing | The "survives" side |
| Cannot be judged, or no verdict within 7 days of the time frame ending | Everyone is refunded |

## Proposal and challenge (both kinds)

1. The settlement service proposes the outcome with a hash of the full Centaur answer and a link to the stored copy.
2. For 2 hours, anyone can challenge with a bond.
3. A challenge triggers a fresh read from Centaur.
   - The fresh read disagrees: the market refunds everyone, and the challenger gets the bond back plus a reward from a fixed fee.
   - The fresh read agrees: the challenger loses the bond to the fee pool.
4. No successful challenge: winners claim their parimutuel share.

Anyone can fetch the stored answer, hash it, and check it against the chain.

## Payouts

Parimutuel: the losing side's stakes, minus a fixed fee that funds challenge rewards, are split among the winning side in proportion to what each staked. If nobody staked on the winning side, everyone is refunded.

## Edge cases

- **Webhook arrives twice:** `propose` runs once per market; the second call reverts.
- **Webhook never arrives:** the settlement service also checks ended theses on a schedule; after 7 days with no verdict, the market refunds.
- **Thesis deleted or merged:** refund.
- **Centaur unreachable at close:** retry for 1 hour; then refund. A result is never proposed from a cached or stale answer.
- **No proposal within 7 days of close, or a challenge unanswered for 7 days:** the contract refuses a late proposal or answer, anyone can call `expire`, and every stake is refunded. The market shows "invalid".
- **Reason reopened after settling:** the settled result stands; the reopen is shown on the market page.
- **Pause pressed:** open markets refund; settled markets are unaffected.
