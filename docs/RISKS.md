# Risks and open questions

Items 1 and 2 were open before the build and are still open. The replay result below is measured.

## Must answer first

1. **Centaur's terms.** Is settling stakes on Centaur's data allowed without a partnership? Ask Centaur in writing. If not, the idea stops here.
2. **Webhook access.** `thesis.ended` needs a partner account. Without it, Reason markets fall back to scheduled checks, which are slower. Backers markets do not need webhooks.

## Known weaknesses

3. **Not new as a category.** Markets on social-media claims, and markets settled by a data provider's own numbers, already exist. The differences have to be visible in the first ten seconds: settlement on real positions, no model deciding, a challenge window, same-day results. If a reader can't see those, this looks like a copy.
4. **Slow results.** Reason markets can run for weeks; people lose interest. That is why Backers markets, which settle in hours, are the main product.
5. **Trust in the proposer.** The proposer key is a point of trust. The answer hash and the challenge window make a wrong result visible and reversible, but the fresh read still comes from the same server. Say so on the site.
6. **Test tokens only.** No real money at any stage of this build. Comparable products use real money, so stakes here mean less.
7. **Thin pools.** Most markets will have few stakers. Parimutuel pools work with any number, and the share card must still read well with three stakers.
8. **Who it is for.** Betting on traders appeals to people who already follow traders. It is not an everyday product for most people. Be honest about that in the pitch.
9. **Platform rules.** Paying people to post on social platforms is banned on at least one major platform. Last Call never pays anyone to post; share cards are optional.
10. **Estimate claims.** The agent's estimate is not a prediction until the 90-day replay says so. The replay result is published below, and it is weak for the question as specified.

## Replay result (measured)

Source: `server/data/replay.json`, generated 15 Dec 2026 over 89 days of Centaur history (18 Sep to 15 Dec 2026). 54 live theses with 6 to 50 backers were used; the holdings rebuild check matched for 54 of 54, with 0 anomalies. Served at `GET /api/replay`.

Question replayed: "Will at least K of the N holders close within W hours?", with K a share of N.

| W | K = N/4 | K = N/3 | K = N/2 | Starts sampled |
|---|---|---|---|---|
| 24 h | 0.1% | 0% | 0% | 2,321 |
| 72 h | 1.0% | 0% | 0% | 767 |
| 168 h | 5.0% | 1.9% | 0% | 319 |

11. **The Backers market as specified opens nothing on today's data.** No (K, W) pair has a base rate between 30% and 70%, so the opener opens no Backers markets. Holders of these theses rarely close as a group: the highest rate is 5% (K = N/4 within 7 days). A market at those rates would be a near-certain NO.
12. **What the same history does support.** The replay also reports a fixed-K question (not used by the opener): at least 1 holder closes within 168 h is 47.6% (n = 319); at least 2 within 336 h is 35.0% (n = 160); at least 3 within 720 h is 43.4% (n = 53). Changing the question to a fixed K, or to longer windows, is a product decision for BUILD.md, not something the opener should do on its own.
13. **Survivor bias in the replay.** Holders are counted among today's backers only, so traders who stopped backing a thesis before today are not in the history. That likely understates how often holders leave.
