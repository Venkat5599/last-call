# Settlement rules

> Status: these are the original rules. The code follows [BUILD.md](BUILD.md), which differs in two places: the Backers question is "at least K of the N opening holders close within W hours", with K and W chosen from the replay, and there are no webhooks yet (Reason markets are checked on the proposer's schedule). The proposal, challenge and payout rules below are built. Proposal and payout are checked end to end on a local chain; challenges are covered by the contract and server tests. See [TESTING.md](TESTING.md).

Every rule is fixed when the market opens, before the first stake.

## Backers markets

The question: "Will at least half of this call's backers stop holding a position on its side before the window ends?"

- **At open:** the market service reads the thesis with `backerLimit=50` and records how many backers hold a position on the thesis's side. Markets only open when `backers.total` fits in that page, and only when at least 6 backers hold.
- **At close:** the same read again. A backer counts as "dropped out" if they no longer hold on that side.
- **Pays:** "dropped out" wins if at least half of the opening holders dropped out; otherwise "stayed" wins.
- **Window:** 24 hours by default.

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
- **Reason reopened after settling:** the settled result stands; the reopen is shown on the market page.
- **Pause pressed:** open markets refund; settled markets are unaffected.
