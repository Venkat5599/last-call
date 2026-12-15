# Settlement rules

> Status: design only.

The rule for every market is fixed before the first stake: the thesis text, its `wrongIf` line and its time frame, all as Centaur recorded them.

| Centaur verdict | Pays |
|---|---|
| Proven wrong (`wrongIf` met) | The "proven wrong" side |
| Played out or target hit | The "survives" side |
| Expired with the reason still standing | The "survives" side |
| Reopened after settling | Nothing changes; the settled result stands and the reopen is shown on the market page |
| Cannot be judged, or no verdict within 7 days of the time frame ending | Everyone is refunded |

## What goes on-chain

- the outcome;
- a hash of the full verdict as received from the webhook;
- a link to the stored verdict with its cited sources.

Anyone can fetch the stored verdict, hash it, and check it against the chain.

## Edge cases

- **Webhook arrives twice:** `settle` runs once per market; the second call reverts.
- **Webhook never arrives:** the settlement service also checks ended theses on a schedule; after 7 days with no verdict, the market refunds.
- **Thesis deleted or merged:** refund.
- **Pause pressed:** open markets refund; settled markets are unaffected.
