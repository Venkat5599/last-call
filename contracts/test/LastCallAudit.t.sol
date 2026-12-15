// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {LastCall} from "../src/LastCall.sol";
import {LastCallBase} from "./LastCall.t.sol";

/// Regression tests for the findings in contracts/AUDIT.md.
contract LastCallAuditTest is LastCallBase {
    uint256 constant TIMEOUT = 7 days;

    function _challenge(uint256 id) internal {
        vm.prank(challenger);
        lc.challenge(id);
    }

    function _expire(uint256 id) internal {
        lc.expire(id);
    }

    // ---------------------------------------------------- A-01: stuck challenge

    function test_Expire_UnansweredChallengeRefundsAndReturnsBond() public {
        uint256 id = _open();
        _stake(alice, id, true, 50e18);
        _stake(bob, id, false, 30e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        uint256 cBefore = token.balanceOf(challenger);
        _challenge(id);
        uint64 endsAt = lc.markets(id).challengeEndsAt;

        vm.warp(uint256(endsAt) + TIMEOUT - 1);
        vm.expectRevert(LastCall.NotExpirable.selector);
        lc.expire(id);

        vm.warp(uint256(endsAt) + TIMEOUT);
        vm.expectEmit(true, false, false, false, address(lc));
        emit LastCall.Expired(id);
        _expire(id);
        assertEq(_status(id), uint256(LastCall.Status.Refunding));
        assertEq(token.balanceOf(challenger), cBefore, "bond back, no reward");

        assertEq(_refund(alice, id), 50e18);
        assertEq(_refund(bob, id), 30e18);
        assertEq(token.balanceOf(address(lc)), lc.feePool());
    }

    function test_Expire_RefundExpiresChallengeLazily() public {
        uint256 id = _open();
        _stake(alice, id, true, 20e18);
        _closeAndPropose(id, LastCall.Outcome.No);
        _challenge(id);
        vm.warp(uint256(lc.markets(id).challengeEndsAt) + TIMEOUT);
        uint256 cBefore = token.balanceOf(challenger);
        assertEq(_refund(alice, id), 20e18);
        assertEq(_status(id), uint256(LastCall.Status.Refunding));
        assertEq(token.balanceOf(challenger), cBefore + lc.CHALLENGE_BOND());
        assertEq(token.balanceOf(address(lc)), 0);
    }

    function test_RevertWhen_ResolveChallengeAfterTimeout() public {
        uint256 id = _open();
        _stake(alice, id, true, 20e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        _challenge(id);
        vm.warp(uint256(lc.markets(id).challengeEndsAt) + TIMEOUT);
        vm.expectRevert(LastCall.TooLate.selector);
        vm.prank(proposer);
        lc.resolveChallenge(id, true);
    }

    function test_ResolveChallenge_JustBeforeTimeout() public {
        uint256 id = _open();
        _stake(alice, id, true, 20e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        _challenge(id);
        vm.warp(uint256(lc.markets(id).challengeEndsAt) + TIMEOUT - 1);
        vm.prank(proposer);
        lc.resolveChallenge(id, true);
        assertEq(_status(id), uint256(LastCall.Status.Settled));
        vm.expectRevert(LastCall.NotExpirable.selector);
        lc.expire(id);
    }

    function test_Expire_ChallengerWhoAlsoStakedGetsBoth() public {
        uint256 id = _open();
        _stake(challenger, id, false, 40e18);
        _stake(alice, id, true, 10e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        uint256 before = token.balanceOf(challenger);
        _challenge(id);
        vm.warp(uint256(lc.markets(id).challengeEndsAt) + TIMEOUT);
        assertEq(_refund(challenger, id), 40e18 + lc.CHALLENGE_BOND());
        assertEq(token.balanceOf(challenger), before + 40e18);
        vm.expectRevert(LastCall.AlreadyClaimed.selector);
        vm.prank(challenger);
        lc.refund(id);
    }

    function test_Expire_WorksWhilePaused() public {
        uint256 id = _open();
        _stake(alice, id, true, 20e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        _challenge(id);
        vm.prank(owner);
        lc.pause();
        vm.warp(uint256(lc.markets(id).challengeEndsAt) + TIMEOUT);
        _expire(id);
        assertEq(_refund(alice, id), 20e18);
    }

    // --------------------------------------------- A-02: proposer never proposes

    function test_Expire_OpenMarketWithNoProposalRefundsEveryone() public {
        uint256 id = _open();
        _stake(alice, id, true, 25e18);
        _stake(bob, id, false, 35e18);
        uint64 closesAt = lc.markets(id).closesAt;

        vm.warp(uint256(closesAt) + TIMEOUT - 1);
        vm.expectRevert(LastCall.NotRefundable.selector);
        vm.prank(alice);
        lc.refund(id);
        vm.expectRevert(LastCall.NotExpirable.selector);
        lc.expire(id);

        vm.warp(uint256(closesAt) + TIMEOUT);
        assertEq(_refund(alice, id), 25e18); // expires lazily
        assertEq(_status(id), uint256(LastCall.Status.Refunding));
        assertEq(_refund(bob, id), 35e18);
        assertEq(token.balanceOf(address(lc)), 0);
    }

    function test_RevertWhen_ProposeAfterTimeout() public {
        uint256 id = _open();
        vm.warp(uint256(lc.markets(id).closesAt) + TIMEOUT);
        vm.expectRevert(LastCall.TooLate.selector);
        vm.prank(proposer);
        lc.propose(id, LastCall.Outcome.Yes, ANSWER, URI);
    }

    function test_Propose_JustBeforeTimeout() public {
        uint256 id = _open();
        vm.warp(uint256(lc.markets(id).closesAt) + TIMEOUT - 1);
        vm.prank(proposer);
        lc.propose(id, LastCall.Outcome.Yes, ANSWER, URI);
        assertEq(_status(id), uint256(LastCall.Status.Proposed));
    }

    function test_RevertWhen_ProposeAfterExpire() public {
        uint256 id = _open();
        vm.warp(uint256(lc.markets(id).closesAt) + TIMEOUT);
        _expire(id);
        vm.expectRevert(LastCall.NotOpen.selector);
        vm.prank(proposer);
        lc.propose(id, LastCall.Outcome.Yes, ANSWER, URI);
    }

    function test_Expire_AfterPausedRefundNoDoubleSpend() public {
        uint256 id = _open();
        _stake(alice, id, true, 25e18);
        _stake(bob, id, false, 5e18);
        vm.prank(owner);
        lc.pause();
        assertEq(_refund(alice, id), 25e18); // paused path zeroes the stake
        vm.warp(uint256(lc.markets(id).closesAt) + TIMEOUT);
        vm.expectRevert(LastCall.NothingToRefund.selector);
        vm.prank(alice);
        lc.refund(id);
        assertEq(_refund(bob, id), 5e18);
        assertEq(token.balanceOf(address(lc)), 0);
    }

    function test_RevertWhen_ExpireProposedOrSettled() public {
        uint256 id = _open();
        _stake(alice, id, true, 20e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        vm.warp(block.timestamp + 30 days);
        vm.expectRevert(LastCall.NotExpirable.selector);
        lc.expire(id);
        lc.settle(id);
        vm.expectRevert(LastCall.NotExpirable.selector);
        lc.expire(id);
        vm.expectRevert(LastCall.UnknownMarket.selector);
        lc.expire(99);
    }

    // ---------------------------------------------- A-03: challenge window bound

    function test_RevertWhen_ConstructorWindowAboveMax() public {
        uint64 maxW = lc.MAX_CHALLENGE_WINDOW();
        vm.expectRevert(LastCall.ZeroWindow.selector);
        new LastCall(address(token), opener, agent, proposer, owner, maxW + 1);
        new LastCall(address(token), opener, agent, proposer, owner, maxW);
    }

    // ------------------------------------------- A-04: estimate after close

    function test_RevertWhen_PostEstimateAtClose() public {
        uint256 id = _open();
        uint64 closesAt = lc.markets(id).closesAt;
        vm.warp(closesAt - 1);
        vm.prank(agent);
        lc.postEstimate(id, 5000, bytes32(0));
        vm.warp(closesAt);
        vm.expectRevert(LastCall.MarketClosed.selector);
        vm.prank(agent);
        lc.postEstimate(id, 9000, bytes32(0));
    }

    // ---------------------------------------------- checks that found no bug

    /// Proposing a side nobody backed, then confirming a challenge: refund, bond kept.
    function test_ZeroWinningPool_ConfirmedChallengeStillRefunds() public {
        uint256 id = _open();
        _stake(alice, id, false, 30e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        _challenge(id);
        vm.prank(proposer);
        lc.resolveChallenge(id, true);
        assertEq(_status(id), uint256(LastCall.Status.Refunding));
        assertEq(lc.feePool(), lc.CHALLENGE_BOND());
        assertEq(_refund(alice, id), 30e18);
        vm.expectRevert(LastCall.NotClaimable.selector);
        vm.prank(alice);
        lc.claim(id);
        assertEq(token.balanceOf(address(lc)), lc.feePool());
    }

    /// Upheld challenge reward only ever comes out of the fee pool, never stakes.
    function test_UpheldReward_NeverTouchesStakes() public {
        // market 0 builds a fee pool of 2% of 50e18 = 1e18
        uint256 a = _open();
        _stake(alice, a, true, 10e18);
        _stake(bob, a, false, 50e18);
        _closeAndPropose(a, LastCall.Outcome.Yes);
        _passWindow(a);
        lc.settle(a);
        assertEq(lc.feePool(), 1e18);

        uint256 b = _open();
        _stake(carol, b, true, 40e18);
        _closeAndPropose(b, LastCall.Outcome.No);
        _challenge(b);
        uint256 before = token.balanceOf(challenger);
        vm.prank(proposer);
        lc.resolveChallenge(b, false);
        assertEq(token.balanceOf(challenger), before + lc.CHALLENGE_BOND() + 1e18);
        assertEq(lc.feePool(), 0);
        assertEq(_refund(carol, b), 40e18);
        // market 0 winners are still fully paid
        assertEq(_claim(alice, a), 10e18 + 49e18);
        assertEq(token.balanceOf(address(lc)), 0);
    }

    /// Timestamp edges: challenge at endsAt-1 works; settle at endsAt works.
    function test_Edges_ChallengeAndSettleBoundaries() public {
        uint256 id = _open();
        _stake(alice, id, true, 10e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        uint64 endsAt = lc.markets(id).challengeEndsAt;
        vm.warp(endsAt - 1);
        vm.expectRevert(LastCall.WindowOpen.selector);
        lc.settle(id);
        _challenge(id);

        uint256 id2 = _open();
        _stake(alice, id2, true, 10e18);
        _closeAndPropose(id2, LastCall.Outcome.Yes);
        vm.warp(lc.markets(id2).challengeEndsAt);
        vm.expectRevert(LastCall.WindowClosed.selector);
        vm.prank(challenger);
        lc.challenge(id2);
        lc.settle(id2);
        assertEq(_status(id2), uint256(LastCall.Status.Settled));
    }

    /// Wallet cap holds across many small calls on both sides.
    function test_WalletCap_ManySmallCalls() public {
        uint256 id = _open();
        for (uint256 i; i < 10; i++) {
            _stake(alice, id, i % 2 == 0, 10e18);
        }
        vm.expectRevert(LastCall.WalletCapExceeded.selector);
        vm.prank(alice);
        lc.stake(id, true, 1);
    }

    /// Dust: tiny winning stakes against a large losing pool. Whatever the claim order,
    /// the contract ends holding exactly the fee pool, and no winner is paid less than
    /// their floor share.
    function testFuzz_Rounding_NoDustLeftBehind(uint256[5] memory w, uint256 lose, uint256 order) public {
        uint256 id = _open();
        uint256 winPool = _stakeWinners(id, w);
        lose = bound(lose, 1, 100e18);
        address loser = makeAddr("loser");
        _fund(loser);
        _stake(loser, id, false, lose);

        _closeAndPropose(id, LastCall.Outcome.Yes);
        _passWindow(id);
        lc.settle(id);
        (uint256 dist,,) = lc.payouts(id);
        assertEq(dist, lose - (lose * 200) / 10_000);

        uint256 paid = _claimAll(id, w, winPool, dist, order % 5);
        assertEq(paid, winPool + dist);
        assertEq(token.balanceOf(address(lc)), lc.feePool());
    }

    function _winners() internal view returns (address[5] memory) {
        return [alice, bob, carol, dave, erin];
    }

    function _stakeWinners(uint256 id, uint256[5] memory w) internal returns (uint256 winPool) {
        address[5] memory who = _winners();
        for (uint256 i; i < 5; i++) {
            w[i] = bound(w[i], 1, 1000);
            _stake(who[i], id, true, w[i]);
            winPool += w[i];
        }
    }

    function _claimAll(uint256 id, uint256[5] memory w, uint256 winPool, uint256 dist, uint256 start)
        internal
        returns (uint256 paid)
    {
        address[5] memory who = _winners();
        for (uint256 k; k < 5; k++) {
            uint256 i = (start + k) % 5;
            uint256 got = _claim(who[i], id);
            assertGe(got, w[i] + (w[i] * dist) / winPool, "below floor share");
            paid += got;
        }
    }
}
