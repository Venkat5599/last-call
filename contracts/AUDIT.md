# Audit notes

Scope: `src/LastCall.sol` and `src/TestToken.sol`. Method: read every path against `docs/BUILD.md` and `docs/SETTLEMENT.md`, then write a test for each concern. Regression tests are in `test/LastCallAudit.t.sol`.

The interface the server and dashboard use did not change. Every fix is additive: one new function (`expire`), one new event (`Expired`), two new errors (`TooLate`, `NotExpirable`), two new constants (`RESOLVE_TIMEOUT`, `MAX_CHALLENGE_WINDOW`).

## Findings

| ID | Severity | Location | Status |
|---|---|---|---|
| A-01 | High | `challenge` / `resolveChallenge` | Fixed |
| A-02 | Medium | `propose` / `refund` | Fixed |
| A-03 | Low | constructor, `propose` | Fixed |
| A-04 | Low | `postEstimate` | Fixed |
| I-01 | Info | `feePool` | Accepted |
| I-02 | Info | `claim` | Accepted |
| I-03 | Info | roles | Accepted |
| I-04 | Info | `stake` caps | Accepted |
| I-05 | Info | `openMarket` | Accepted |

### A-01 High: a challenge nobody answers locks the market forever

`challenge` moves a market to `Challenged`. Only `resolveChallenge` (proposer only) leaves that state. If the proposer key is lost or the service stops, every stake and the challenger's bond stay in the contract with no way out. `pause` does not help: its refund path only covers `Open` markets.

Fix: `expire(id)`, callable by anyone, also while paused. Once `now >= challengeEndsAt + RESOLVE_TIMEOUT` (7 days), the market moves to `Refunding`, emits `Expired(id)`, and the challenger gets the bond back. No reward is paid, since nothing was proven. `refund` runs the same step first, so stakers can just call `refund`. From that time on `resolveChallenge` reverts `TooLate()`, so the result depends only on the clock and a late answer cannot race an expiry.

Tests: `test_Expire_UnansweredChallengeRefundsAndReturnsBond`, `test_Expire_RefundExpiresChallengeLazily`, `test_RevertWhen_ResolveChallengeAfterTimeout`, `test_ResolveChallenge_JustBeforeTimeout`, `test_Expire_ChallengerWhoAlsoStakedGetsBoth`, `test_Expire_WorksWhilePaused`.

### A-02 Medium: a market the proposer never proposes stays locked

After `closesAt` a market stays `Open` until the proposer calls `propose`. If it never does, stakes can only come back if the owner pauses the whole contract. That ties every staker's funds to two keys staying alive.

Fix: the same `expire(id)` covers an `Open` market at `closesAt + RESOLVE_TIMEOUT`. It moves to `Refunding`. From that time on `propose` reverts `TooLate()`. A staker who already took their stake back through the pause path has a zero stake, so they cannot be paid twice.

Tests: `test_Expire_OpenMarketWithNoProposalRefundsEveryone`, `test_RevertWhen_ProposeAfterTimeout`, `test_Propose_JustBeforeTimeout`, `test_RevertWhen_ProposeAfterExpire`, `test_Expire_AfterPausedRefundNoDoubleSpend`, `test_RevertWhen_ExpireProposedOrSettled`.

### A-03 Low: a huge challenge window makes `propose` revert forever

`propose` computes `uint64(block.timestamp) + CHALLENGE_WINDOW`. A window near `type(uint64).max` overflows, so every proposal reverts and every market locks. Only the deployer sets the window, but nothing stopped a typo.

Fix: the constructor rejects a window above `MAX_CHALLENGE_WINDOW` (30 days) with `ZeroWindow()`. The new timeout sums are done in `uint256`, so a far `closesAt` cannot overflow them.

Test: `test_RevertWhen_ConstructorWindowAboveMax`.

### A-04 Low: the agent could change its estimate after close

`postEstimate` only checked that the market was `Open`. Between `closesAt` and the proposal, the agent could move its estimate toward the known result and look better than it was.

Fix: `postEstimate` reverts `MarketClosed()` once `now >= closesAt`. The server only posts right after opening, so it is not affected.

Test: `test_RevertWhen_PostEstimateAtClose`.

### I-01 Info: the fee pool has no way out

Fees and forfeited bonds go to `feePool`. They only leave as challenger rewards. Anything beyond that stays in the contract for good. This is by design for a test token with no value. Adding an owner withdrawal would add trust, so it was not added.

### I-02 Info: unclaimed winnings stay in the contract

There is no claim deadline. A winner who never claims leaves their stake and share in the contract. Nobody else can take it.

### I-03 Info: the proposer is trusted

The proposer proposes and answers challenges. It could propose a wrong result and confirm it, or challenge its own proposal from another address and uphold it to take up to `CHALLENGE_BOND` from the fee pool per market. Stakes are never at risk from the reward: it is capped by the fee pool, which holds only fees and bonds. The timeout in A-01 and A-02 removes the liveness part of this trust, not the honesty part.

Test: `test_UpheldReward_NeverTouchesStakes`.

### I-04 Info: caps are per address

`MAX_STAKE_PER_WALLET` holds across many calls and both sides, but one person can use many addresses. The faucet limits how fast they can fund them.

Test: `test_WalletCap_ManySmallCalls`.

### I-05 Info: the opener picks `closesAt` with no upper bound

A market can close far in the future, which keeps stakes in until then. The opener is a trusted server role. Stakers see `closesAt` before they stake.

## Checked, no bug

- **Rounding and dust.** Each winner gets `floor(stake * distributable / winningPool)`. The winner whose claim brings the paid stake up to the winning pool gets `distributable - paid so far`, which is never below their floor share. The winning pool cannot change after settling (stakes and pause refunds need `Open`). Once every winner claims, the contract holds exactly the fee pool, whatever the claim order. Tests: `testFuzz_Rounding_NoDustLeftBehind`, `testFuzz_ConservationAcrossOutcomes`.
- **Fee pool vs reward.** The fee is taken out of the losing pool before the split, so it is never owed to a winner. The reward is `min(feePool, CHALLENGE_BOND)`. Test: `test_UpheldReward_NeverTouchesStakes`.
- **Double spend across states.** `claim` and `refund` share the `claimed` flag. `claim` needs `Settled` with Yes or No. `refund` needs `Refunding` or `Settled` Invalid. No state moves from one set to the other. The pause refund zeroes the stake instead of setting the flag, so a later claim or refund finds nothing.
- **Claim on a proposal past its window.** `claim` and `refund` settle first. If the call then reverts, the settle is rolled back with it; `settle` or another caller can do it again.
- **Bonds.** Confirmed: the bond goes to the fee pool. Upheld: bond plus reward to the challenger. Expired: bond back. Only one challenge per market, because `challenge` needs `Proposed`.
- **Yes proposed with an empty yes pool.** Settles to `Refunding` with no fee, also after a confirmed challenge. Test: `test_ZeroWinningPool_ConfirmedChallengeStillRefunds`.
- **Pause during Proposed or Challenged.** Settle, claim, refund, challenge, `resolveChallenge` and `expire` all still work. Only `openMarket`, `stake` and `propose` stop.
- **Timestamp edges.** `stake` stops at `closesAt`; `propose` starts at `closesAt`. `challenge` stops at `challengeEndsAt`; `settle` starts at `challengeEndsAt`. `propose` and `resolveChallenge` stop exactly when `expire` starts. No second where two of these overlap. Test: `test_Edges_ChallengeAndSettleBoundaries`.
- **Reentrancy.** Every function that moves tokens is `nonReentrant`, and state is written before each transfer. `settle` moves no tokens. Test: `test_RevertWhen_ClaimReentersThroughToken`.
- **Casts.** `block.timestamp` fits `uint64` for billions of years. Pools fit `uint256` many times over under the caps.
- **Opener input.** `closesAt` in the past, `threshold` of 0, `threshold > openingHolders`, and a Reason market with holders all revert `BadParams()`. Existing tests cover each.
- **TestToken.** Standard balance and allowance checks, infinite allowance is not decreased, no transfer to the zero address, no hooks, no admin mint.

## Numbers

- `forge test`: 114 tests pass (95 before the audit, 19 added).
- `forge coverage`: `LastCall.sol` 100% lines, 97.9% statements, 93.2% branches, 100% functions. `TestToken.sol` 100% on all four.
- Gas: `forge snapshot` writes `.gas-snapshot`.
