# Risks and open questions

Answer these before writing code.

1. **Centaur's terms.** Is using thesis verdicts to settle stakes allowed? Ask Centaur in writing first. If not, the idea stops here.
2. **Webhook access.** `thesis.ended` needs a partner account. Without it, settlement falls back to polling, which is slower and must not record anything from a stale answer.
3. **Trust in the settler.** The settler key is a single point of trust. The verdict hash on-chain makes cheating visible, but not impossible. Say so on the site.
4. **Test tokens only.** No real money at any stage of this build.
5. **Pricing claims.** The agent's odds are not predictions until the 90-day replay says so. If the replay is weak, the odds are shown as "opening price", with the replay result next to it.
6. **Thin markets.** Most markets will have few stakers. The share card must still read well with three stakers.
