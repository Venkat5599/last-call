# Design

> Status: design only. Nothing here is built.

## Parts

| Part | Job | Holds |
|---|---|---|
| Web app | Lists open markets, lets people stake, shows share cards | Nothing secret |
| Market service | Opens a market for each new thesis, serves market pages | The Centaur API key (server only) |
| Pricing agent | Posts opening odds with plain-words reasons | A key that can call `postPrice` only |
| Settlement service | Receives `thesis.ended`, writes the verdict on-chain | The webhook secret and the settler key |
| Market contract | Holds stakes, enforces caps, pays out | Test tokens |

The browser never talks to Centaur. Only the server holds the API key and the webhook secret.

## Data flow

```mermaid
flowchart LR
  C[Centaur API v2] -->|new theses| M[Market service]
  M -->|openMarket| K[(Market contract)]
  C -->|signals| P[Pricing agent]
  P -->|postPrice + reasons| K
  U[People] -->|stake| K
  C -->|thesis.ended webhook| S[Settlement service]
  S -->|settle: verdict, sources, hash| K
  K -->|payouts| U
```

## Centaur reads

- `GET /v2/theses` (limit 50 per page) to find live theses, with `assetId` on each item.
- `GET /v2/theses/{id}?backerLimit=50` for backers and each backer's current holding side.
- `GET /v2/assets?assetIds=` to resolve asset names; a thesis carries no symbol.
- `thesis.ended` webhooks for settlement (needs a partner account).
- Asset ids are not permanent, so the market stores the thesis id, never only the asset id.

## The contract

- `openMarket(thesisId, closesAt)`: only the market service.
- `postPrice(marketId, odds)`: only the pricing agent key; it cannot stake or withdraw.
- `stake(marketId, side, amount)`: anyone; reverts above the per-wallet or per-market cap, after close, or while paused.
- `settle(marketId, outcome, verdictHash, sourcesUri)`: only the settler key; one time per market.
- `refund(marketId)`: when the outcome is "cannot judge" or the market is paused.
- `pause()`: freezes staking everywhere and enables refunds.

## Pricing agent

Inputs, all from Centaur: share of backers still holding, backers who left in the last 24 hours, whether an opposing thesis exists and how many back it, and the trader's 30-day record. Output: odds plus up to three plain sentences naming those inputs. It posts once when a market opens and may update while staking is open. Before any odds are shown to people, the rule is replayed over 90 days of ended theses and the result is published, good or bad.
