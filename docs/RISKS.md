# Risks and open questions

Answer these before writing code.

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
10. **Estimate claims.** The agent's estimate is not a prediction until the 90-day replay says so. Publish the replay result, good or bad.
