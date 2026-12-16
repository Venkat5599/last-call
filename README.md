<table>
<tr>
<td width="48%" valign="middle">

<h1>LAST CALL</h1>

<p><b>Will a trader's call hold, and will its own backers stay? Stake test tokens on it. Centaur's record settles it.</b></p>

<p>No one at Last Call picks the winner. Test tokens only, no real money at any stage.</p>

<p>
<a href="https://github.com/Venkat5599/last-call/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Venkat5599/last-call/actions/workflows/ci.yml/badge.svg?branch=main"></a>
<a href="#tests"><img alt="tests 363 passing" src="https://img.shields.io/badge/tests-363%20passing-2ea44f"></a>
<a href="https://sepolia.basescan.org/address/0xCeA7187C110943EbFf9b84EaFDB4AeD674c688bC"><img alt="Base Sepolia" src="https://img.shields.io/badge/network-Base%20Sepolia%2084532-0052FF"></a>
<a href="https://repo.sourcify.dev/84532/0xCeA7187C110943EbFf9b84EaFDB4AeD674c688bC"><img alt="Sourcify exact match" src="https://img.shields.io/badge/Sourcify-exact%20match-2ea44f"></a>
<a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
</p>

<p>
<a href="https://last-call-delta-seven.vercel.app/app/"><img alt="Live app" src="https://img.shields.io/badge/%E2%96%B6%20Live%20app-Vercel-111111"></a>
<a href="docs/media/last-call-demo.mp4"><img alt="Watch demo, local copy, 3:00" src="https://img.shields.io/badge/Watch%20demo-3%3A00%20local%20copy-c0392b"></a>
<a href="https://x.com/Archuser__/status/2133265765839343793"><img alt="Demo post" src="https://img.shields.io/badge/Demo%20post-000000?logo=x&logoColor=white"></a>
<a href="#judge-path"><img alt="Judge path" src="https://img.shields.io/badge/Judge%20path-3%20steps-6f42c1"></a>
</p>

</td>
<td width="52%" valign="middle" align="center">

<a href="docs/media/last-call-demo.mp4"><img src="docs/media/poster.webp" alt="Frame at 0:24 of the demo: the live markets list on Base Sepolia, each card with its holders still holding, the estimate of yes and the close time" width="100%"></a>
<br>
<sub>▶ 3:00 narrated demo. Click the frame for the committed copy.</sub>

</td>
</tr>
</table>

A well-known trader posts "long BTC". Their followers want two answers: will the call hold, and do the people who backed it with a real position still believe it? Last Call opens a small market on that second question for calls that Centaur tracks, prices it from 88 days of history, and settles it from Centaur's record of who still holds. A proposer posts the result with a hash of the full answer. Anyone can check the hash in the browser, and anyone can challenge for 2 hours before a single token pays out.

| 363 tests | 32 markets | 46.4% of 317 | 2 h |
|:---:|:---:|:---:|:---:|
| 114 contract · 96 server · 109 dashboard · 44 verifier | opened on Base Sepolia by the server's own opener, all from live theses | how often "at least 1 of N holders leaves within 7 days" came true in the replay | challenge window on the live contract, read from chain |

### How a market lives

| 1 · Open | 2 · Estimate | 3 · Stake | 4 · Close | 5 · Propose | 6 · Challenge | 7 · Pay |
|---|---|---|---|---|---|---|
| The opener counts the backers holding a live thesis and writes N, K and the close time on chain | An agent posts a yes estimate with up to 3 reasons, starting from the replay's base rate | Anyone stakes test tokens on yes or no, under a wallet cap and a pool cap | Staking stops at `closesAt`, before the result can be known | The server reads Centaur fresh, stores the answer and posts its keccak256 hash on chain | For 2 hours anyone can post a 10-token bond; a wrong or unmatched answer refunds the market | Winners split the losing side, minus a 2% fee, in proportion to their stake |

## Judge path

<table>
<tr>
<td width="33%" valign="top">

**1 · Open a live market**

Go to the [live app](https://last-call-delta-seven.vercel.app/app/) and click any card. The server opened each one on Base Sepolia from a live Centaur thesis. Read the question, the trader's reason, the holders list (6 to 24 per market today) and the estimate with its reasons. It starts from 46.4% of 317 past cases.

</td>
<td width="33%" valign="top">

**2 · See how it settles**

Click **How it settles** in the sidebar. It shows the rules, the limits read from the contract (100 per wallet, 5,000 per pool, bond 10, fee 2%, window 2 h) and the replay table with every sample size, including the rows that were never used.

</td>
<td width="33%" valign="top">

**3 · Watch a full cycle**

Live markets first close on **23 Dec 2026**, so the settle step is shown on a local test chain with the clock moved forward 7 days. The [demo video](docs/media/last-call-demo.mp4) runs open, stake, propose, hash match and payout. `make demo` gives a clickable local copy with a settled market and a wrong result caught by the verifier.

</td>
</tr>
</table>

Want to stake on the live chain? Add Base Sepolia (84532) to your wallet, open **Wallet** in the app and press **Get test tokens**. You need a little Base Sepolia ETH for gas.

## Live status

Read on 16 Dec 2026 at Base Sepolia block 72,618,829: `marketCount()` returns 32, `CHALLENGE_WINDOW()` returns 7200, and `/api/health` reports `ok: true` with `centaur: "ok"`. "Verified" means a command in this README was run and passed.

| Surface | Status | Evidence |
|---|---|---|
| Contracts | Live on Base Sepolia, source verified | LastCall [`0xCeA7187C110943EbFf9b84EaFDB4AeD674c688bC`](https://sepolia.basescan.org/address/0xCeA7187C110943EbFf9b84EaFDB4AeD674c688bC), TestToken [`0x285EE57A2aB854F19085C1d246240a9F3C81FDbd`](https://sepolia.basescan.org/address/0x285EE57A2aB854F19085C1d246240a9F3C81FDbd), both an exact match on Sourcify. Roles in [contracts/deployments/84532.json](contracts/deployments/84532.json). 114 tests, 100% line coverage of `LastCall.sol`, review in [contracts/AUDIT.md](contracts/AUDIT.md) |
| Live markets | 32 open, all Backers markets, 0 staked yet | [`/api/markets?status=all`](https://last-call-delta-seven.vercel.app/api/markets?status=all). Each asks "at least 1 of N holders within 7 days", N from 6 to 24. Closes run from 23 Dec 2026, 07:02 UTC to 23 Dec, 11:41 UTC |
| Settlement on the live chain | Not yet: no live market has closed | Until 23 Dec the settle step is shown on a local chain: `make e2e` (15 passed, 0 failed, 0 skipped) and `make demo` |
| Server and jobs | Live, Docker on a VPS behind Caddy | [`/api/health`](https://lastcall-api.187-127-137-136.sslip.io/api/health). 96 unit tests, plus 10 live Centaur checks that pass with a key. Each answer records chain id, contract, `readAt` and `readBlock` |
| Replay | Published | [`/api/replay`](https://last-call-delta-seven.vercel.app/api/replay): 88 days, 54 live theses, rebuild matched 54 of 54. 5 of 15 (K, W) pairs fall in the 30% to 70% band; the opener takes the shortest |
| Reason markets | Built, none open | In a sample of past theses only 1 of 79 seven-day windows ended proven wrong (1.3%). No window gives a fair bet, so the server opens none and says so in `/api/replay` |
| Dashboard and landing | Live on Vercel | [App](https://last-call-delta-seven.vercel.app/app/), [landing](https://last-call-delta-seven.vercel.app). 109 tests, typecheck and build pass. Landing checked at 4 widths with no console errors |
| Verifier | Built, runs with anyone's own key | 44 tests. On a local chain it agreed with an honest proposal, caught and challenged two wrong ones, and both markets were refunded ([docs/VERIFIER.md](docs/VERIFIER.md)) |
| Integration QA | Done | [docs/QA.md](docs/QA.md): every API route, job, contract path, page and the landing on one local chain. Bugs D-01 to D-08, S-01, S-02, W-01 and R-01 fixed and re-tested; contracts had none |
| CI | Runs on every push | [`.github/workflows/ci.yml`](.github/workflows/ci.yml): link and name policy, shellcheck, forge build and test, server typecheck and test, dashboard typecheck, test and build |
| Outside audit | None | The contract review in [contracts/AUDIT.md](contracts/AUDIT.md) is our own |

## ▶ Demo

Published demo post: https://x.com/Archuser__/status/2133265765839343793

[Main demo, 3:00](docs/media/last-call-demo.mp4) · [`make e2e` on its own, 0:42](docs/media/last-call-e2e.mp4) · [script and how it was made](docs/DEMO-VIDEO.md) · [what the e2e cut shows](docs/E2E-VIDEO.md)

| Video | Length | What it shows |
|---|---|---|
| [`last-call-demo.mp4`](docs/media/last-call-demo.mp4) | 3:00 | The live markets on Base Sepolia, how it settles, then the full `make e2e` cycle on a local test chain with the clock moved forward 7 days: open, stake, propose, answer hash match, payout. It ends on a settled market where "Check the answer" shows Match, and a wrong result caught by the verifier |
| [`last-call-e2e.mp4`](docs/media/last-call-e2e.mp4) | 0:42 | The same cycle as a terminal replay of one real run, with a LOCAL CHAIN banner on every frame. It ends on `e2e: 15 passed, 0 failed, 0 skipped` |

*Both are narrated with a text-to-speech voice. Every number said is on screen or in the repo. The poster at the top is the frame at 0:24, recorded when 6 markets were open; 32 are open now.*

## Screenshots

Captured from the live site at 1440x900 on 16 Dec 2026.

<table>
<tr>
<td width="50%"><img src="docs/media/live-markets.webp" alt="Live markets list"><br><sub><b>Markets</b> — Open 32. First card: NVIDIA, long, "at least 1 of the 19 holders within 7 days?", 19/19 still holding, estimate 46%, closes in 6 days 12 h.</sub></td>
<td width="50%"><img src="docs/media/live-market.webp" alt="Market 2 detail"><br><sub><b>Market 2</b> — Bitcoin, long: 24/24 still holding, estimate 46% from 317 past cases, staking closes 23 Dec 12:32, cap 100 per wallet and 5,000 per pool.</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/media/live-settles.webp" alt="How it settles"><br><sub><b>How it settles</b> — six steps from open to payout, and the limits read from the contract: 100, 5,000, bond 10, fee 2%, window 2 h.</sub></td>
<td width="50%"><img src="docs/media/live-replay.webp" alt="Replay table"><br><sub><b>Replay</b> — K = 1 within 7 days came true in 147 of 317 windows (46%), the shortest row in the 30% to 70% band.</sub></td>
</tr>
</table>

## Without Centaur, there is no Last Call

| Last Call needs | Only Centaur gives | Without it |
|---|---|---|
| A call tied to real positions | Theses with backers and each backer's current holding side | Opinions with nothing at stake |
| A count of who is still in | `backers.total` and `backers.items[].holding` per thesis | No way to settle a Backers market |
| A rule fixed before anyone stakes | The thesis's `wrongIf` line and its time frame | A rule we would have to invent |
| A neutral ending | The thesis verdict (proven wrong, played out, expired) with citations | Our own judgement, which no one should trust |
| A way to know a reason ended | The thesis `status` and `end` (`at`, `reason`), read every 10 minutes | No settlement source for Reason markets |
| History to price a fair question | `/events` and `/positions/open` per trader, rebuilt over 88 days | Odds we would have to guess |

Remove Centaur and there is nothing to bet on and nothing to settle with.

## Contents

- [Judge path](#judge-path) · [Live status](#live-status) · [Demo](#-demo) · [Screenshots](#screenshots)
- [Without Centaur, there is no Last Call](#without-centaur-there-is-no-last-call)
- [Two kinds of market](#two-kinds-of-market)
- [How a market works](#how-a-market-works)
- [Architecture](#architecture)
- [Where each rule is enforced](#where-each-rule-is-enforced)
- [Attack → answer](#attack--answer)
- [What is different here](#what-is-different-here)
- [Run it yourself](#run-it-yourself)
- [Run your own verifier](#run-your-own-verifier)
- [Reference](#reference): configuration, full command reference, deploy, troubleshooting
- [Limitations](#limitations) · [Security](#security)
- [Project layout](#project-layout) · [Tests](#tests) · [Docs](#docs) · [License](#license)

## Two kinds of market

| Market | The question | Settles from | Runs for |
|---|---|---|---|
| **Backers** | "Will at least 1 of the 19 holders close their position within 7 days?" | Which of the holders at open still hold a position on the call's side at close, read from Centaur | About a week (1 to 4 weeks) |
| **Reason** | "Will this reason be proven wrong within N days?" | How Centaur ended the thesis (proven wrong, played out, expired), read by polling | 7 to 30 days |

Backers markets are the main product. Only someone with Centaur's backer holdings can settle them. The question is always "at least K of the N holders within W". K and W come from a replay of the last 88 days: the server only uses a pair whose past rate sat between 30% and 70%, and takes the shortest such window. Today that is K = 1 within 7 days, which came true in 46.4% of 317 past windows. That rate counts only traders who still back the call today, so it can be biased.

Reason markets are the second product. They are built (opener, estimate, watcher, proposer), but none open, because the history gives no fair window. The full replay is in [docs/RISKS.md](docs/RISKS.md#reason-markets-measured).

## How a market works

1. **Open.** The opener picks a live thesis with at most 50 backers, at least 6 of whom hold its side. It records that count (Backers) or the `wrongIf` line and time frame (Reason) and opens a pool. Only the opener key can open a market.
2. **Estimate.** A pricing agent reads Centaur's signals and posts an estimate with up to three plain sentences on why. Every number in those sentences must be one of its inputs. The agent can only post estimates; it can never stake or move funds.
3. **Stake.** Pools are parimutuel: stakes on each side go into one pot, and the winning side splits it in proportion to what each person staked. There is no market maker and no liquidity to provide, which suits markets with few stakers.
4. **Close.** Staking closes before the result can be known: at the end of the window for Backers, at the end of the time frame for Reason.
5. **Propose.** The server reads Centaur fresh, stores the full answer, and proposes the outcome on chain with the answer's hash and a link to it. If Centaur cannot be reached it retries for an hour, then proposes Invalid and everyone is refunded. It never proposes from a cached answer.
6. **Challenge window.** For 2 hours anyone can challenge with a 10-token bond. A challenge first checks that the stored answer hashes to `answerHash`. If it is missing or does not match, the challenge is upheld. Otherwise the server reads Centaur again. If the fresh read disagrees, the market refunds everyone and the challenger gets the bond back plus a reward of up to one bond from the fee pool. If it agrees, the bond goes to the fee pool.
7. **Pay.** After the window closes with no successful challenge, the contract pays the winning side. If nobody staked on the winning side, everyone is refunded.

If no result is proposed within 7 days of close, or a challenge goes unanswered for 7 days, anyone can call `expire` and every stake is refunded. The pause switch freezes staking and refunds open markets. Full rules: [docs/SETTLEMENT.md](docs/SETTLEMENT.md).

**Check the answer yourself.** On a proposed market, press "Check the answer". The browser downloads the stored Centaur answer, hashes it with keccak256 and compares it with the hash on chain. They match, or the page says they do not.

## Architecture

```mermaid
flowchart TB
  subgraph people["People"]
    direction LR
    wallet["Staker's wallet<br/>stake, claim, refund, challenge"]
    verifier["verifier/src/cli.ts<br/>re-checks every proposal with your own key"]
  end
  subgraph site["Browser · static files on Vercel"]
    direction LR
    landing["web/index.html<br/>landing at /"]
    dash["dashboard/src/App.tsx<br/>markets, detail, how it settles, wallet"]
  end
  subgraph server["Server · Docker on a VPS · server/src"]
    direction LR
    api["api/app.ts<br/>HTTP API under /api"]
    opener["jobs/opener.ts<br/>opens markets, posts the estimate"]
    proposer["jobs/proposer.ts<br/>proposes, answers challenges"]
    store["store.ts<br/>stored answers, opening facts"]
  end
  subgraph outside["Outside"]
    direction LR
    centaur[("Centaur API<br/>theses, backers, events")]
    chain[("contracts/src/LastCall.sol<br/>Base Sepolia 84532")]
  end
  wallet --> dash
  dash -->|"/api/*"| api
  dash -->|"stake, claim, challenge"| chain
  verifier -->|"answer bytes"| api
  verifier -->|"fresh reads"| centaur
  verifier -->|"challenge"| chain
  opener -->|"theses, backers"| centaur
  proposer -->|"fresh read at close"| centaur
  opener -->|"openMarket, postEstimate"| chain
  proposer -->|"propose with answerHash, resolveChallenge"| chain
```

The browser never talks to Centaur and never sees the key; it reads the server's `/api` and writes to the chain through the user's wallet. The server is the only holder of the Centaur key and the three role keys, and the verifier crosses every boundary with a key of its own.

```mermaid
sequenceDiagram
  autonumber
  participant P as Proposer (server)
  participant C as Centaur API
  participant L as LastCall.sol
  participant A as Anyone (browser or verifier)
  Note over L: closesAt passes, staking stops
  P->>C: fresh read: which opening holders still hold
  P->>P: store the full answer, keccak256 it
  P->>L: propose(outcome, answerHash, answerUri)
  A->>P: GET /api/markets/:id/answer
  A->>A: keccak256(bytes) equals answerHash on chain?
  alt the hash or the outcome looks wrong
    A->>L: challenge() with a 10-token bond
    P->>C: hash check, then a fresh read
    P->>L: resolveChallenge(confirmed)
    alt upheld
      L-->>A: stakes refunded, bond back plus reward
    else confirmed
      L-->>L: bond to the fee pool, result stands
    end
  else 2 h pass with no challenge
    A->>L: settle(), then claim()
    L-->>A: parimutuel share, minus 2% on the losing side
  end
```

| HTTP route | Returns |
|---|---|
| `GET /api/health` | `ok`, chain id, contract, Centaur status, last run of each job |
| `GET /api/config` | Chain id, RPC, contract, token, challenge window |
| `GET /api/markets?status=open\|proposed\|settled\|all` | Every market with its question, holders, estimate and pool |
| `GET /api/markets/:id` | Thesis, `wrongIf`, holders list, citations (X links dropped), proposal |
| `GET /api/markets/:id/answer` | The exact stored bytes whose keccak256 is `answerHash`; 409 if they do not match |
| `GET /api/candidates` | Theses eligible for a Backers market now, with N, (K, W) and base rate |
| `GET /api/replay` | The replay tables, method, survivorship note and the Reason result |

Parts, data flow and the agent: [docs/DESIGN.md](docs/DESIGN.md). Every interface: [docs/BUILD.md](docs/BUILD.md).

## Where each rule is enforced

| Rule | Contract or module | The test that covers it |
|---|---|---|
| Staking stops at close | `LastCall.sol` `stake` | `test_RevertWhen_StakeAtClose`, `test_Stake_JustBeforeClose` |
| 100 tokens per wallet per market, both sides counted | `LastCall.sol` `stake` | `test_RevertWhen_StakeOverWalletCapAcrossSides`, `test_WalletCap_ManySmallCalls` |
| 5,000 tokens per market | `LastCall.sol` `stake` | `test_RevertWhen_StakeOverPoolCap` |
| Only the opener opens, with sane parameters | `LastCall.sol` `openMarket` | `test_RevertWhen_OpenMarketNotOpener`, `test_RevertWhen_OpenBackersWithThresholdAboveHolders` |
| The agent only posts estimates, never after close | `LastCall.sol` `postEstimate` | `test_RevertWhen_PostEstimateNotAgent`, `test_RevertWhen_PostEstimateAtClose` |
| One proposal, only after close | `LastCall.sol` `propose` | `test_RevertWhen_ProposeBeforeClose`, `test_RevertWhen_ProposeTwice` |
| Nothing pays inside the challenge window | `LastCall.sol` `settle`, `claim` | `test_RevertWhen_SettleDuringWindow`, `test_RevertWhen_ClaimDuringWindow` |
| An upheld challenge refunds; the reward never touches stakes | `LastCall.sol` `resolveChallenge` | `test_ChallengeUpheld_RefundsAndPaysCappedReward`, `test_UpheldReward_NeverTouchesStakes` |
| Payouts add up to the pot, with no dust left | `LastCall.sol` `claim` | `testFuzz_ConservationAcrossOutcomes`, `testFuzz_Rounding_NoDustLeftBehind` |
| Stakes can never be locked | `LastCall.sol` `expire` | `test_Expire_OpenMarketWithNoProposalRefundsEveryone`, `test_Expire_UnansweredChallengeRefundsAndReturnsBond` |
| Pause refunds open markets and leaves settled ones alone | `LastCall.sol` `pause` | `test_Pause_OpenMarketRefundsAndPoolsShrink`, `test_Pause_DoesNotTouchSettledMarkets` |
| The served answer is the hashed answer | `server/src/core/answer.ts`, `server/src/api/app.ts` | `round-trips: the hash on chain matches the stored bytes`, `GET /api/markets/:id/answer serves the exact bytes whose hash is on chain` |
| A missing or altered answer loses the challenge | `server/src/jobs/proposer.ts` | `upholds when the stored answer does not hash to the on-chain answerHash, even if the outcome agrees`, `upholds when the stored answer is missing, even if the outcome agrees` |
| Never propose from a cached read | `server/src/jobs/proposer.ts`, `server/src/centaur/client.ts` | `retries while Centaur is unreachable, then proposes Invalid after 1 hour`, `serves last-good for cached reads but never for fresh reads` |
| Questions come from the replay's 30% to 70% band | `server/src/core/kw.ts` | `prefers the shortest window with a usable rate in 30-70%`, `never uses a sample under 20 and returns null outside the band` |
| The estimate's text uses only its inputs | `server/src/core/estimate.ts` | `numbers check rejects a number that is not an input` |
| No X links reach a reader | `server/src/core/citations.ts`, `dashboard/src/lib/api.ts` | `drops X citations and strips X links from text`, `renders the thesis, holders and citations, and never an x.com link` |
| The browser checks the hash itself | `dashboard/src/pages/market.tsx` `AnswerCheck` | `hashes the exact bytes and reports a match`, `reports a mismatch` |
| The verifier applies the server's rules, not a drifted copy | `verifier/src/core.ts` | `shares the constants`, `same outcome and end: proven wrong before close` |

## Attack → answer

| The attack | What stops it | The test that answers it |
|---|---|---|
| The proposer posts the wrong outcome | 2 h challenge window, and the verifier re-derives it | `proposer says NO, the rebuild at closesAt says YES`, `test_ChallengeUpheld_RefundsAndPaysCappedReward` |
| The proposer swaps the stored answer after proposing | The hash on chain no longer matches; the API answers 409 | `flags served bytes that differ from answerHash, even when the outcome is right`, `reports the server's 409 as a mismatch` |
| The proposer goes silent | Late proposals revert; anyone can `expire` and refund | `test_RevertWhen_ProposeAfterTimeout`, `test_Expire_OpenMarketWithNoProposalRefundsEveryone` |
| The proposer ignores a challenge | `expire` after 7 days returns the bond and every stake | `test_Expire_UnansweredChallengeRefundsAndReturnsBond` |
| Stake after the result is known | Staking stops at close and after a proposal | `test_RevertWhen_StakeAtClose`, `test_RevertWhen_StakeAfterProposal` |
| One whale floods a market | Wallet cap across both sides and many calls; pool cap | `test_RevertWhen_StakeOverWalletCapInOneCall`, `test_WalletCap_ManySmallCalls` |
| Grief with a pointless challenge | The bond goes to the fee pool; one challenge per market | `test_ChallengeConfirmed_BondToFeePoolAndSettles`, `test_RevertWhen_ChallengeTwice` |
| Challenge after the window | Refused at `challengeEndsAt` | `test_RevertWhen_ChallengeAtWindowEnd` |
| Re-enter through the token on claim | `nonReentrant`, state written before each transfer | `test_RevertWhen_ClaimReentersThroughToken` |
| Claim twice | One claim per wallet | `test_RevertWhen_ClaimTwice` |
| The agent changes its estimate after close | Refused at `closesAt` (finding A-04) | `test_RevertWhen_PostEstimateAtClose` |
| The agent invents numbers in its reasons | Every number must be an input | `numbers check rejects a number that is not an input` |
| A short backer page makes N look small | A truncated page is refused | `refuses a truncated backer page` |
| A lopsided question attracts free money | No market opens outside the 30% to 70% band | `opens nothing when no (K, W) pair is in the 30-70% band` |
| A crafted market id in the URL | Plain decimal ids only (finding S-01) | `accepts plain decimal market ids only (S-01)` |
| The Centaur key leaks through an error | Errors carry details, never the key | `puts 422 details in the error, never the key` |

## What is different here

Markets on social-media claims are not new. Others have built "tag a bot on a post and a bet opens under it", with AI agents reading the news to decide the outcome. Live products run markets on how much people talk about a project, settled by the data provider's own numbers, and people criticise them because nobody can see how the provider decides. Reputation markets on people exist too, and avoid settlement by never ending.

- **The settlement source is the traders' own record.** Backers markets settle on real positions held or closed, not on what anyone said. Reason markets settle on the trader's own "wrong if" line, fixed before the first stake.
- **No model decides the outcome.** A model only writes the estimate's explanation.
- **Anyone can challenge a result before it pays.** Posting a hash of the evidence is common. Last Call adds a window where a wrong result can be reversed.
- **Odds set from history.** Each Backers question is sized so it came true 30% to 70% of the time in the past 88 days. Results take about a week, not hours.

What it is not: a trading app (it never buys or sells the asset), advice (the estimate shows what the agent read, the pool shows what stakers think), or a judge (Centaur's record decides, and anyone can check it).

## Run it yourself

You need [Foundry](https://getfoundry.sh) (`anvil`, `cast`, `forge`), Node 22 or newer, python3 and curl. macOS and Linux both work.

```sh
make -C contracts wallets                     # once: four role wallets in contracts/.env (gitignored)
cp -n server/.env.example server/.env.local   # then put your Centaur key in it
make dev                                      # anvil, contracts, API, dashboard, landing
make e2e                                      # a full market cycle on a throwaway chain, about a minute
```

`make dev` starts anvil on 8545, deploys the contracts if they are missing, starts the API on 8787, the dashboard on 5173 and the landing on 8080, then prints the URLs. The first run installs npm packages. Ctrl-C stops everything it started. A taken port is not fatal: it moves to the next free one and prints it.

| Open | URL |
|---|---|
| Landing | http://localhost:8080/ |
| App | http://localhost:5173/app/ (http://localhost:8080/app/ redirects there) |
| API | http://localhost:8787/api/health |

To stake from a browser wallet, add a network with RPC `http://127.0.0.1:8545` and chain id 31337, then use the faucet on the Wallet page. The opener runs a few seconds after the API starts and opens up to 3 Backers markets on live theses; they close in 7 days. `make e2e` moves the local chain's clock forward so you can see one settle. `make demo` builds a clickable local copy with open, settled and reversed markets from live Centaur data ([docs/DEMO.md](docs/DEMO.md)); `make demo-stop` stops it.

## Run your own verifier

The proposer is one key, and it also answers challenges. You do not have to trust it. `verifier/` checks every proposal with your own Centaur key: it fetches the stored answer, checks its hash against the chain, works out the outcome again from Centaur (Backers: who held at close, rebuilt from events and open positions; Reason: how the thesis ended), and with `--challenge` and your own funded wallet it challenges a wrong result inside the window. It is a dry run by default.

```bash
cd verifier && npm ci && cd ..
CENTAUR_API_KEY=your-own-key npx tsx verifier/src/cli.ts check \
  --rpc https://sepolia.base.org --deployment contracts/deployments/84532.json --api https://your-last-call-host
# keep watching and act: add VERIFIER_PRIVATE_KEY=0x... and use `watch --interval-min 5 --challenge`
```

It still trusts Centaur's data; it removes trust in our proposer. `./verifier/scripts/demo-local.sh` shows it agreeing with an honest proposal and catching and challenging two wrong ones on a local chain. What it can and cannot catch: [docs/VERIFIER.md](docs/VERIFIER.md#what-it-can-catch-and-what-it-cannot).

## Reference

<details>
<summary><b>Configuration</b>: which file holds which variable</summary>

Every variable name is listed in [.env.example](.env.example), grouped by the file that holds it. Values never go in that file.

| File (gitignored) | Holds |
|---|---|
| `contracts/.env` | `DEPLOYER_PRIVATE_KEY`, `OPENER_PRIVATE_KEY`, `AGENT_PRIVATE_KEY`, `PROPOSER_PRIVATE_KEY` |
| `contracts/.env.addresses` | `DEPLOYER`, `OPENER`, `AGENT`, `PROPOSER`, `OWNER` |
| `server/.env.local` | `CENTAUR_API_KEY` and the server settings (`PORT`, `RPC_URL`, `CHAIN_ID`, `PUBLIC_BASE_URL`, `DASHBOARD_ORIGIN`, `JOBS`, job intervals, `LOGS_BLOCK_RANGE`) |
| `dashboard/.env.local` | `VITE_API_BASE` (public, compiled into the app) |

The Centaur key is read only by the server. The server reads the role keys from `contracts/.env` at runtime and never copies them.

| Contract constant | Value |
|---|---|
| `MAX_STAKE_PER_WALLET` | 100 test tokens per market |
| `MAX_POOL` | 5,000 test tokens per market |
| `CHALLENGE_BOND` | 10 test tokens |
| `FEE_BPS` | 200 (2% of the losing side, funds challenge rewards) |
| `RESOLVE_TIMEOUT` | 7 days |
| `CHALLENGE_WINDOW` | 7,200 s on Base Sepolia, 120 s on a local chain (max 30 days) |

</details>

<details>
<summary><b>Full command reference</b></summary>

| What | Command |
|---|---|
| Everything local, one command | `make dev` |
| One origin: landing, `/app` and `/api` on 8080 | `make preview` |
| Clickable local demo, then stop it | `make demo`, `make demo-stop` |
| End to end on a throwaway chain (ports 8645, 8887, `.e2e/`) | `make e2e` |
| Contracts | `make test-contracts` |
| Server unit tests (no network) | `make test-server` |
| Server live checks against Centaur (needs the key) | `make test-server-live` |
| Dashboard typecheck and tests | `make test-dashboard` |
| All three offline suites | `make test` |
| Verifier tests | `cd verifier && npm test` |
| No X links, no personal names | `make check-links` |
| Shell scripts | `make lint-scripts` |
| Deploy to anvil on 8545 | `make deploy-local` |
| Base Sepolia: check, then deploy | `make deploy-sepolia-check`, `make deploy-sepolia` |

`make e2e` uses its own ports and data dir, so it runs next to `make dev`. Each step prints PASS, FAIL or SKIP. What each suite covers: [docs/TESTING.md](docs/TESTING.md).

</details>

<details>
<summary><b>Deploy</b>: local chain, Base Sepolia, public hosting, one origin</summary>

**Local chain.** `make deploy-local` deploys to anvil on 8545 with a 120 second challenge window and writes `contracts/deployments/31337.json`. `make dev` does this for you.

**Base Sepolia (chain 84532).**

```sh
make deploy-sepolia-check   # balances and a gas simulation, never sends
make deploy-sepolia         # deploys if the deployer is funded
```

The script uses the keys in `contracts/.env`, RPC `https://sepolia.base.org` and a 7,200 second (2 hour) challenge window. If the deployer is unfunded it stops with exit code 2 and prints the deployer address and the amount to send. On success it writes `contracts/deployments/84532.json`. Then run the server with `CHAIN_ID=84532 RPC_URL=https://sepolia.base.org`. That RPC caps `eth_getLogs` at 200 blocks; the server halves its step on the error by itself, or set `LOGS_BLOCK_RANGE=200`. The live server uses `https://base-sepolia-rpc.publicnode.com`, which takes 9,000.

**Public hosting.** `scripts/deploy-vps.sh` builds the server image and runs it in Docker behind Caddy. `scripts/deploy-vercel.sh` puts the landing and the dashboard on Vercel with `/api/*` rewritten to the server. Details: [docs/OPERATIONS.md](docs/OPERATIONS.md#hosting).

**One origin (preview or your own host).**

```sh
npm --prefix server run dev   # the API on 8787, in another terminal
make preview                  # builds the dashboard, serves http://localhost:8080
```

`scripts/serve.mjs` has no dependencies. It serves `web/` at `/`, `dashboard/dist` at `/app/` (unknown paths fall back to the app's `index.html`) and proxies `/api/*` to the server. The dashboard is built with an empty `VITE_API_BASE`, so it calls `/api` on its own origin. On a host, run the server and `HOST=0.0.0.0 PORT=<port> node scripts/serve.mjs` behind TLS, and set `PUBLIC_BASE_URL` on the server to the public origin so answer links point at it. Set `PUBLIC_SITE_URL=https://<your-host>` for `serve.mjs` too: link-preview scrapers need an absolute `og:image`, so when it is set the landing HTML is served with `og:image` rewritten to `https://<your-host>/og.png` and an `og:url` for the page. Unset, `web/` is served byte for byte. Open the landing through a server, not as `web/index.html` from disk: its `/app/` links need the single origin.

</details>

<details>
<summary><b>Troubleshooting</b></summary>

| Symptom | Fix |
|---|---|
| `contracts/.env missing` | Run `make -C contracts wallets` once. |
| `forge: command not found` | Install Foundry. The scripts add `~/.foundry/bin` to `PATH` themselves. |
| Dashboard says "not answering", log mentions another Vite dev process | Vite 8 allows one dev server per project unless `--bypass-lock` is passed. `make dev` detects a live Vite dev server for `dashboard/` and passes it itself. Force it with `DASH_BYPASS_LOCK=1 make dev`, or turn detection off with `DASH_BYPASS_LOCK=0`. |
| A port is in use | `make dev` moves to the next free port and prints which (an EVM node with chain id 31337 already on `ANVIL_PORT` is reused). Choose ports with `ANVIL_PORT`, `API_PORT`, `DASH_PORT` or `WEB_PORT`; `E2E_ANVIL_PORT` or `E2E_API_PORT` for `make e2e`. |
| The app shows no markets | The opener needs `server/data/replay.json`, a Centaur key and live theses with at least 6 holders. Check `.dev/server.log` for `opener:` lines. |
| `GET /api/health` reports `centaur: "error"` | The key is missing or wrong in `server/.env.local`, or Centaur is down. What the jobs do then: [docs/OPERATIONS.md](docs/OPERATIONS.md#when-centaur-is-down). |
| Wallet transactions fail after restarting anvil | A restarted anvil is a new chain. `make dev` redeploys; reset the account's nonce in the wallet. |
| `/app/` returns "dashboard not built" in preview | Run `make build` (or `make preview`, which builds first). |
| `make deploy-sepolia` stops with NOT FUNDED | Send Base Sepolia ETH (chain 84532, not Ethereum Sepolia) to the printed deployer address. |

</details>

## Limitations

- **No live market has settled yet.** The first live close is 23 Dec 2026. Until then the settle, challenge and payout steps are shown on a local chain (`make e2e`, `make demo`, the demo video), with the clock moved forward 7 days.
- **Reason markets are built but none open.** Only 1 of 79 seven-day windows ended proven wrong, and no 7, 14 or 30 day row reaches 30%. If one ever opens, a thesis can end days before close while staking is still open; the watcher flags it within 10 minutes and the page warns, but nothing on chain closes early.
- **The proposer is a point of trust.** The answer hash, the challenge window and the verifier make a wrong result visible and reversible, but the proposer key also answers challenges. If it stays silent, `expire` refunds everyone after 7 days.
- **Centaur's data is trusted.** Neither the server nor the verifier can catch wrong data at the source.
- **K = 1 is a weak question.** One trader closing for any reason settles it. Bigger K only reaches the band at 14 or 30 days, and the 30-day rows rest on 53 windows.
- **The replay is small and biased.** 54 theses; holders are counted among today's backers only, which likely understates how often holders leave, and windows of one thesis are not independent.
- **Thin pools, test tokens.** No real money at any stage, and 0 tokens are staked on the live markets so far.
- **Results arrive by polling, not webhooks.** Thesis ends are read every 10 minutes.
- **No outside audit.** The contract review is our own.

Every open question and how it was measured: [docs/RISKS.md](docs/RISKS.md).

## Security

- Keys live only in gitignored `.env` files. Nothing in git holds a key, and the scripts never print one. `make e2e` uses anvil impersonation, so it reads no key at all. On the VPS the role keys move to a tmpfs file and are unset before node starts.
- The browser never sees the Centaur key. The dashboard talks to the server's `/api`, never to Centaur.
- Each role key does one job: the agent posts estimates, the opener opens markets, the proposer proposes and answers challenges, the owner can pause. None of them can move a stake.
- The proposer is limited three ways: the answer hash lets anyone check the stored answer; a challenge is upheld when that answer is missing or does not match; and the [verifier](#run-your-own-verifier) re-derives every result with someone else's key and challenges a wrong one.
- No links to X in the app, API or docs, except the published demo post in this README. The server and the dashboard both drop such citations, and `make check-links` fails CI on any other X link in shipped content; it allows that one exact URL and nothing else.
- The contracts have 114 tests, fuzz tests and an adversarial review ([contracts/AUDIT.md](contracts/AUDIT.md)). Four findings were fixed, including a timeout so stakes can never be locked. There is no outside audit.

Found a problem? Open an issue on this repository. Do not post a working exploit against the live contract in public; describe the class of bug and we will follow up.

## Project layout

```
contracts/   Foundry: LastCall.sol, TestToken.sol, 114 tests, deploy script, ABIs, deployments/, AUDIT.md
server/      Node API and jobs: Centaur client, opener, estimate agent, proposer, responder, replay (96 tests)
dashboard/   The app (Vite, React), served under /app/ (109 tests)
verifier/    Independent watchtower CLI: re-checks every proposal with your own key, can challenge (44 tests)
web/         Static landing page
scripts/     dev.sh, e2e.sh, demo-prep.sh, serve.mjs, deploy-base-sepolia.sh, deploy-vps.sh, deploy-vercel.sh, check-links.sh
ops/         vercel.json template (static site plus the /api rewrite)
docs/        Build spec, design, settlement rules, risks, operations, testing, QA, verifier, demo videos
docs/media/  The demo videos, the poster frame and the live screenshots
```

## Tests

Counts come from the runners: `forge test --json` grouped by file, and the Vitest JSON reporter for the three TypeScript suites. Every test passes.

| Suite | Runner | Files | Tests |
|---|---|---|---|
| Contracts | `forge test` | `contracts/test/LastCall.t.sol` (83), `LastCallAudit.t.sol` (19), `TestToken.t.sol` (12) | 114 |
| Server unit | Vitest | 11 files in `server/test/` | 96 |
| Dashboard | Vitest | 10 files in `dashboard/tests/` | 109 |
| Verifier | Vitest | 4 files in `verifier/test/` | 44 |
| **Total** | | | **363** |

Not in the badge: the 10 live Centaur checks in `server/test/live/` (they need a key and never run in CI), and the 15 steps of `make e2e`, which runs the real server against a local chain and live Centaur data. What each suite covers: [docs/TESTING.md](docs/TESTING.md).

## Docs

| File | What is in it |
|---|---|
| [docs/BUILD.md](docs/BUILD.md) | The interface the code follows: contract, API, jobs, dashboard pages |
| [docs/DESIGN.md](docs/DESIGN.md) | Parts, data flow, the contract, the pricing agent |
| [docs/SETTLEMENT.md](docs/SETTLEMENT.md) | Both market types, every outcome, the challenge window, refunds |
| [docs/RISKS.md](docs/RISKS.md) | Open questions, known weaknesses and the measured replay result |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | Hosting, jobs and schedules, Centaur outages, pausing, answering a challenge by hand |
| [docs/TESTING.md](docs/TESTING.md) | What each test suite covers and how to run it |
| [docs/VERIFIER.md](docs/VERIFIER.md) | The independent verifier: how to run it, what it can and cannot catch |
| [docs/QA.md](docs/QA.md) | Integration QA findings and the commit that fixed each |
| [docs/DEMO.md](docs/DEMO.md) | The clickable local demo |
| [docs/DEMO-VIDEO.md](docs/DEMO-VIDEO.md), [docs/E2E-VIDEO.md](docs/E2E-VIDEO.md) | The scripts of both videos and how they were made |
| [contracts/AUDIT.md](contracts/AUDIT.md) | Adversarial review of the contracts: findings and fixes |
| [contracts/README.md](contracts/README.md) | Contract rules, wallets and deploy details |

## License

MIT. See [LICENSE](LICENSE). The dashboard's UI template keeps its own MIT notice in [dashboard/LICENSE-template](dashboard/LICENSE-template).
