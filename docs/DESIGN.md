# Design

> Status: built. This is the original design; [BUILD.md](BUILD.md) is the interface the code follows, and the README's live status table says what is verified.

## Parts

| Part | Job | Holds |
|---|---|---|
| Web app | Lists open markets, takes stakes, shows share cards | Nothing secret |
| Market service | Opens Backers and Reason markets, records opening counts, serves market pages | The Centaur API key (server only) |
| Pricing agent | Posts an estimate with plain-words reasons | A key that can call `postEstimate` only |
| Settlement service | Reads the result from Centaur, proposes it on-chain, answers challenges with a fresh read | The webhook secret and the proposer key |
| Market contract | Holds parimutuel pools, enforces caps, runs the challenge window, pays out | Test tokens |

The browser never talks to Centaur. Only the server holds the API key and the webhook secret.

## Data flow

```mermaid
flowchart LR
  C[Centaur API v2] -->|live theses, backers| M[Market service]
  M -->|openMarket + opening count| K[(Market contract)]
  C -->|signals| P[Pricing agent]
  P -->|postEstimate + reasons| K
  U[People] -->|stake| K
  C -->|backers at close / thesis.ended| S[Settlement service]
  S -->|propose: outcome, hash, link| K
  X[Anyone] -->|challenge + bond| K
  K -->|challenge| S
  S -->|fresh read: confirm or reverse| K
  K -->|payouts or refunds| U
```

## Centaur reads

- `GET /v2/theses` (limit 50 per page) to find live theses, with `assetId` on each item.
- `GET /v2/theses/{id}?backerLimit=50`: `backers.items[].holding.direction` is each backer's current side; `backers.total` says whether the page was truncated. A Backers market only opens on theses whose backers fit in one fully read page, so the count is exact.
- `GET /v2/assets?assetIds=` to resolve asset names; a thesis carries no symbol.
- `thesis.ended` webhooks for Reason markets (needs a partner account), with a scheduled check as backup.
- Asset ids are not permanent, so markets store the thesis id, never only the asset id.

## The contract

- `openMarket(thesisId, kind, openingCount, closesAt)`: only the market service.
- `postEstimate(marketId, estimate)`: only the pricing agent key; it cannot stake or withdraw.
- `stake(marketId, side, amount)`: anyone; reverts above the per-wallet or per-market cap, after close, or while paused.
- `propose(marketId, outcome, answerHash, answerUri)`: only the proposer key; once per market; starts the 2-hour challenge window.
- `challenge(marketId)`: anyone, with a bond, during the window.
- `resolveChallenge(marketId, confirmed)`: only the settlement service, after a fresh read. Reversed means refund everyone and reward the challenger; confirmed means the bond is lost.
- `claim(marketId)`: after the window, winners take their parimutuel share.
- `refund(marketId)`: when the outcome cannot be judged, a challenge succeeds, or the market is paused.
- `pause()`: freezes staking everywhere and enables refunds.

## Pricing agent

Inputs, all from Centaur: the share of backers still holding, backers who left in the last 24 hours, whether an opposing thesis exists and how many back it, and the trader's 30-day record. Output: an estimate plus up to three plain sentences naming those inputs.

The estimate is information, not a price: stakes go into parimutuel pools, so the agent never sets what anyone pays. Before any estimate is shown, the rule is replayed over the last 90 days of Centaur history (the most `/events` returns) and the result is published, good or bad. If the replay is weak, the estimate is labelled as such.
