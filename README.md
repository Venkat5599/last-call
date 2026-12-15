# Last Call

**Will a trader's call survive? Stake on it. The trader's own stated reason decides.**

> **Status: design stage. Nothing is built yet.** This repository holds the design, the settlement rules and the risks. There is no app, contract or data in it. Every number in these docs is a design limit, not a result.

## Contents
- [The idea](#the-idea)
- [Why it needs Centaur](#why-it-needs-centaur)
- [How a market works](#how-a-market-works)
- [The demo moment](#the-demo-moment)
- [Limits anyone can check](#limits-anyone-can-check)
- [What it is not](#what-it-is-not)
- [Docs](#docs)

## The idea

A well-known trader posts "long BTC". Their followers have one question: will this call hold? Today they guess.

Last Call opens a small market on every live call that Centaur tracks. Each call comes with the trader's own reason, what would prove it wrong, and a time frame. Anyone can stake on one side: **the reason survives** or **the reason is proven wrong** before the time frame ends. When Centaur records how the reason ended, the market settles and the payout is automatic.

Nobody at Last Call decides who won. The trader wrote the "wrong if" line, and Centaur's verdict, with its cited sources, settles it.

## Why it needs Centaur

| Last Call needs | Centaur gives | Without it |
|---|---|---|
| A call tied to a real position | Theses with backers and each backer's current holding | Opinions with nothing at stake |
| A rule fixed before anyone stakes | The thesis's `wrongIf` line and its time frame | A rule we would have to invent |
| A neutral ending | The thesis verdict (proven wrong, played out, expired) with citations | Our own judgement, which no one should trust |
| A push the moment it ends | `thesis.ended` webhooks | Polling every thesis |
| Signals to set fair opening odds | Backers holding or leaving, the opposing thesis, the trader's track record | Odds pulled from nowhere |

Remove Centaur and there is nothing to bet on and nothing to settle with.

## How a market works

1. **Open.** A new thesis appears. Last Call opens a market with the thesis text, the `wrongIf` line, the time frame and the trader's handle.
2. **Opening odds.** A pricing agent reads Centaur's signals (share of backers still holding, backers leaving in the last day, strength of the opposing thesis, the trader's 30-day record) and posts opening odds with its reasons in plain words. The agent can only post a price; it can never stake or move funds.
3. **Stake.** Anyone stakes test tokens on "survives" or "proven wrong", up to the caps below.
4. **Close.** Staking closes when the thesis ends or the time frame runs out, whichever comes first.
5. **Settle.** The settlement service receives Centaur's `thesis.ended` webhook, writes the verdict, the cited source links and a hash of the full verdict on-chain, and the contract pays out. "Expired" pays the "survives" side; "proven wrong" pays the other side. Anything Centaur cannot judge refunds everyone.

Full rules: [docs/SETTLEMENT.md](docs/SETTLEMENT.md).

## The demo moment

A thesis ends while the demo is running. The webhook arrives, the market settles, payouts land in the wallets, and a share card appears:

> "Long BTC, wrong if it breaks below the washout low: **proven wrong** on 16 Dec. 63% of stakers saw it coming."

## Limits anyone can check

Every limit lives in the contract, not in a server setting:

- test tokens only, no real money;
- a stake cap per wallet per market, and a cap per market;
- markets open only for theses Centaur tracks, and settle only from a signed verdict;
- a pause switch that freezes staking and refunds open markets;
- the pricing agent's key can post prices and nothing else.

## What it is not

- Not a trading app. It never buys or sells the asset.
- Not advice. The odds show what stakers think, with the agent's reasons next to its opening price.
- Not a judge. Last Call never decides whether a reason broke; Centaur's verdict does, with its sources shown.

## Docs

| File | What is in it |
|---|---|
| [docs/DESIGN.md](docs/DESIGN.md) | Parts, data flow, the contract, the pricing agent |
| [docs/SETTLEMENT.md](docs/SETTLEMENT.md) | Every verdict and what it pays, edge cases, refunds |
| [docs/RISKS.md](docs/RISKS.md) | Open questions to answer before building |
