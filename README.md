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
