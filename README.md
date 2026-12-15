# Last Call

**Will a trader's call survive, and will their own backers stay? Stake on it. Centaur's record decides.**

> **Status: design stage. Nothing is built yet.** This repository holds the design, the settlement rules and the risks. There is no app, contract or data in it. Every number in these docs is a design limit, not a result.

## Contents
- [The idea](#the-idea)
- [Two kinds of market](#two-kinds-of-market)
- [Why it needs Centaur](#why-it-needs-centaur)
- [How a market works](#how-a-market-works)
- [The demo moment](#the-demo-moment)
- [Limits anyone can check](#limits-anyone-can-check)
- [What already exists, and what is different here](#what-already-exists-and-what-is-different-here)
- [What it is not](#what-it-is-not)
- [Docs](#docs)

## The idea

A well-known trader posts "long BTC". Their followers want to know two things: will this call hold, and do the people who backed it still believe it?

Last Call opens small markets on calls that Centaur tracks. Each call comes with the trader's own reason, what would prove it wrong, its time frame, and the traders who back it with a real position. Anyone stakes test tokens on one side. Centaur's record settles the market and the payout is automatic.

Nobody at Last Call decides who won. The trader wrote the "wrong if" line, the backers' positions are what they are, and anyone can challenge a settlement before it pays.

## Two kinds of market

| Market | The question | Settles from | Runs for |
|---|---|---|---|
| **Backers** | "Will half of this call's backers drop out within 24 hours?" | The number of backers still holding a position on the call's side, read from Centaur at open and at close | Hours |
| **Reason** | "Will this reason be proven wrong before its time frame ends?" | Centaur's verdict on the thesis, with its cited sources | Days to weeks |

Backers markets are the main product. They settle the same day, so the result is fast and visible. Only someone with Centaur's backer holdings can settle them. Reason markets are the slower, second product.

## Why it needs Centaur

| Last Call needs | Centaur gives | Without it |
|---|---|---|
| A call tied to real positions | Theses with backers and each backer's current holding side | Opinions with nothing at stake |
| A count of who is still in | `backers.total` and `backers.items[].holding` per thesis | No way to settle a Backers market |
| A rule fixed before anyone stakes | The thesis's `wrongIf` line and its time frame | A rule we would have to invent |
| A neutral ending | The thesis verdict (proven wrong, played out, expired) with citations | Our own judgement, which no one should trust |
| A push the moment a reason ends | `thesis.ended` webhooks | Polling every thesis |

Remove Centaur and there is nothing to bet on and nothing to settle with.

## How a market works

1. **Open.** The market service picks a live thesis, records the opening count of backers still holding (Backers market) or the `wrongIf` line and time frame (Reason market), and opens a pool.
2. **Estimate.** A pricing agent reads Centaur's signals and posts an estimate with up to three plain sentences on why. The estimate is shown next to the live pool split. The agent can only post estimates; it can never stake or move funds.
3. **Stake.** Pools are **parimutuel**: stakes on each side go into one pot, and the winning side splits it in proportion to what each person staked. There is no market maker and no liquidity to provide, which suits markets with few stakers.
4. **Close.** Staking closes before the result can be known: at the end of the window for Backers markets, at the end of the time frame or when the thesis ends for Reason markets.
5. **Propose.** The settlement service reads the result from Centaur and proposes it on-chain with a hash of the full answer and a link to it.
6. **Challenge window.** For 2 hours, anyone can challenge by posting a small bond. A challenge triggers a fresh read from Centaur. If the fresh read disagrees with the proposal, the market refunds everyone and the challenger gets the bond back with a reward. If it agrees, the challenger loses the bond.
7. **Pay.** After the window closes without a successful challenge, the contract pays the winning side.

Full rules: [docs/SETTLEMENT.md](docs/SETTLEMENT.md).

## The demo moment

A Backers market opened in the morning on a fresh call: 12 traders backed it. By the afternoon, 7 have closed their positions without a word. The window closes, the result is proposed, the challenge window passes, and payouts land. A share card appears:

> "Long BTC. 12 traders backed it at 09:00. By 15:00, 7 had quietly left. 71% of stakers saw it coming."

The numbers in that card are an illustration of the format, not a result.

## Limits anyone can check

Every limit lives in the contract, not in a server setting:

- test tokens only, no real money at any stage;
- a stake cap per wallet per market, and a cap per market;
- markets open only on theses Centaur tracks;
- every result waits 2 hours for a challenge before it pays;
- a pause switch that freezes staking and refunds open markets;
- the pricing agent's key can post estimates and nothing else.

## What already exists, and what is different here

Markets on social-media claims are not new. Hackathon teams have built "tag a bot on a post and a bet opens under it", with AI agents reading the news to decide the outcome; these placed in sponsor prizes, not in the finals. Live products already run markets on how much people talk about a project, settled by the data provider's own numbers, and people criticise them because nobody can see how the provider decides. Reputation markets on people exist too, and avoid settlement altogether by never ending.

What Last Call does differently:

- **The settlement source is the traders' own record.** Backers markets settle on real positions held or closed, not on what anyone said about them. Reason markets settle on the trader's own "wrong if" line, fixed before the first stake.
- **No model decides the outcome.** Prior work uses an AI to read the news and pick a winner. Here, a model only writes the estimate's explanation.
- **Anyone can challenge a result before it pays.** Prior work posts a hash of its evidence. Last Call does that and adds a window where a wrong result can be reversed.
- **Same-day results.** Backers markets settle in hours, so the result is visible while people still care about the call.

## What it is not

- Not a trading app. It never buys or sells the asset.
- Not advice. The estimate shows what the agent read, with its reasons; the pool shows what stakers think.
- Not a judge. Last Call never decides whether a reason broke or whether a backer left; Centaur's record does, and anyone can check it.

## Docs

| File | What is in it |
|---|---|
| [docs/DESIGN.md](docs/DESIGN.md) | Parts, data flow, the contract, the pricing agent |
| [docs/SETTLEMENT.md](docs/SETTLEMENT.md) | Both market types, every outcome, the challenge window, refunds |
| [docs/RISKS.md](docs/RISKS.md) | Open questions to answer before building |
