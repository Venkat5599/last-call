# Risks and open questions

Item 1 was open before the build and is still open; item 2 is handled by polling. The replay result below is measured.

## Must answer first

1. **Centaur's terms.** Is settling stakes on Centaur's data allowed without a partnership? Ask Centaur in writing. If not, the idea stops here.
2. **Webhook access.** `thesis.ended` needs a partner account. Settled without it: Reason markets are settled by polling (a fresh read at the close time, plus a check every 10 minutes that records an early end). Backers markets never needed webhooks.

## Known weaknesses

3. **Not new as a category.** Markets on social-media claims, and markets settled by a data provider's own numbers, already exist. The differences have to be visible in the first ten seconds: settlement on real positions, no model deciding, a challenge window, odds sized from measured history. If a reader can't see those, this looks like a copy.
4. **Slow results.** Backers markets do not settle in hours. On today's data the shortest question with a 30-70% base rate runs 7 days (other usable rows run 14 and 30 days), so a Backers market takes about a week, up to 4 weeks. Reason markets can run for weeks too. People may lose interest before the result. The fast parts of a demo are the answer check and the challenge window; a full cycle in minutes only happens on a local chain with the clock moved forward.
5. **Trust in the proposer.** The proposer key is a point of trust. The answer hash and the challenge window make a wrong result visible and reversible, but the fresh read still comes from the same server. Say so on the site.
6. **Test tokens only.** No real money at any stage of this build. Comparable products use real money, so stakes here mean less.
7. **Thin pools.** Most markets will have few stakers. Parimutuel pools work with any number, and the share card must still read well with three stakers.
8. **Who it is for.** Betting on traders appeals to people who already follow traders. It is not an everyday product for most people. Be honest about that in the pitch.
9. **Platform rules.** Paying people to post on social platforms is banned on at least one major platform. Last Call never pays anyone to post; share cards are optional.
10. **Estimate claims.** The agent's estimate starts from the replay's base rate for the market's (K, W). It is a historical rate, not a tested forecast.

## Replay result (measured)

Source: `server/data/replay.json`, generated 16 Dec 2026 from fresh reads over 88 days of Centaur history (19 Sep to 16 Dec 2026). 54 live theses with 6 to 50 backers were used; the holdings rebuild check matched for 54 of 54, with 0 anomalies. Served at `GET /api/replay`.

Question replayed (the one markets use): "Will at least K of the N holders close their position within W?", with K fixed.

| W | K = 1 | K = 2 | K = 3 | Windows sampled |
|---|---|---|---|---|
| 24 h | 10.2% | 0.5% | 0% | 2,330 |
| 3 days | 26.1% | 3.5% | 0.3% | 769 |
| 7 days | **46.4%** | 17.0% | 3.2% | 317 |
| 14 days | 66.7% | 31.4% | 15.1% | 159 |
| 30 days | 83.0% | 64.2% | 39.6% | 53 |

11. **The first question did not work.** The original question used K as a share of N ("half of the holders within 24 hours"). It came true in 0 of 2,330 windows, and no share-based row reaches 30% below 30 days. That table is still in `replay.json` (`shareBased`, marked not used). Markets now use fixed K.
12. **What the opener uses.** The shortest usable row in the 30-70% band: K = 1 within 7 days (46.4%, n = 317). With 1 <= K <= N - 1 and N >= 6. On 16 Dec 2026 it opened 3 markets on a local chain from live data, each "at least 1 of 19 (or 24) holders within 7 days".
13. **K = 1 is a weak question.** "At least one of 19 holders leaves within a week" says little about the call itself; one trader closing for any reason settles it. Bigger K only reaches the band at 14 or 30 days, and the 30-day rows have only 53 windows.
14. **Survivor bias in the replay.** Holders are counted among today's backers only, so traders who stopped backing a thesis before today are not in the history. That likely understates how often holders leave, so the real rates may be higher than shown.
15. **Small, overlapping sample.** 54 theses, and windows of the same thesis share the same traders. The 317 windows behind the 7-day rate are not independent.

## Reason markets (measured)

Source: `server/data/replay.json` (`reason`), generated 16 Dec 2026, served at `GET /api/replay`.

16. **No Reason markets open.** Centaur's list does not serve ended theses, so 150 random thesis ids were read one by one (225 requests over two runs). For theses with 6+ backers, proven wrong within 7 days: 1 of 79 windows (1.3%); 14 days: 1 of 38 (2.6%); 30 days: 1 of 17 (5.9%, under the 20-window minimum). By horizon: structural 0 of 39 at 7 days, swing 1 of 25. No row reaches 30%, so the opener opens none and says so. Over all 70 sampled theses whatever their backers: 1 of 584 windows within 7 days (0.2%). The thing a Reason market asks about almost never happens within a month.
17. **Thin, biased sample.** The table rests on 6 theses with 6+ backers and a single proven-wrong ending. 76 of the 150 ids were deleted (404) and cannot be read, so their endings are missing; if deleted theses were often proven wrong, the true rate is higher. Backer counts are today's. Windows of one thesis are not independent. Reruns read the same seeded ids from the cache; widening the sample costs about one request per id.
18. **Known result while staking is open.** If a Reason market ever opens, a thesis can be proven wrong days before the close time. The contract has no early close, so stakes stay open and a late staker could back "yes" knowing the answer. The watcher records the end within 10 minutes and the API shows it (`thesisEnded`); the dashboard must warn on it, and the owner can pause. Not solved on chain.
19. **Settled only by Centaur's verdict.** "Proven wrong" means Centaur set `end.reason = "invalidated"`. The server does not judge the `wrongIf` line itself, and a verdict Centaur dates before the close time but publishes after the proposal can only be caught by a challenge.

