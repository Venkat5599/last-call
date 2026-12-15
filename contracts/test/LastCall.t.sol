// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {LastCall} from "../src/LastCall.sol";
import {TestToken} from "../src/TestToken.sol";

/// Shared setup and helpers.
abstract contract LastCallBase is Test {
    TestToken token;
    LastCall lc;

    address opener = makeAddr("opener");
    address agent = makeAddr("agent");
    address proposer = makeAddr("proposer");
    address owner = makeAddr("owner");

    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address carol = makeAddr("carol");
    address dave = makeAddr("dave");
    address erin = makeAddr("erin");
    address challenger = makeAddr("challenger");

    uint64 constant WINDOW = 2 hours;
    uint64 constant THESIS = 4242;
    bytes32 constant ANSWER = keccak256("answer");
    string constant URI = "http://localhost:8787/api/markets/0/answer";

    function setUp() public virtual {
        vm.warp(1_700_000_000);
        token = new TestToken();
        lc = new LastCall(address(token), opener, agent, proposer, owner, WINDOW);
        address[6] memory users = [alice, bob, carol, dave, erin, challenger];
        for (uint256 i; i < users.length; i++) {
            _fund(users[i]);
        }
    }

    function _fund(address who) internal {
        vm.startPrank(who);
        token.faucet();
        token.approve(address(lc), type(uint256).max);
        vm.stopPrank();
    }

    function _open() internal returns (uint256 id) {
        vm.prank(opener);
        id = lc.openMarket(THESIS, LastCall.Kind.Backers, 12, 4, uint64(block.timestamp + 1 days));
    }

    function _stake(address who, uint256 id, bool yes, uint256 amount) internal {
        vm.prank(who);
        lc.stake(id, yes, amount);
    }

    function _closeAndPropose(uint256 id, LastCall.Outcome outcome) internal {
        LastCall.Market memory m = lc.markets(id);
        if (block.timestamp < m.closesAt) vm.warp(m.closesAt);
        vm.prank(proposer);
        lc.propose(id, outcome, ANSWER, URI);
    }

    function _passWindow(uint256 id) internal {
        vm.warp(lc.markets(id).challengeEndsAt);
    }

    function _status(uint256 id) internal view returns (uint256) {
        return uint256(lc.markets(id).status);
    }

    function _claim(address who, uint256 id) internal returns (uint256 got) {
        uint256 before = token.balanceOf(who);
        vm.prank(who);
        lc.claim(id);
        got = token.balanceOf(who) - before;
    }

    function _refund(address who, uint256 id) internal returns (uint256 got) {
        uint256 before = token.balanceOf(who);
        vm.prank(who);
        lc.refund(id);
        got = token.balanceOf(who) - before;
    }
}

contract LastCallDeployTest is LastCallBase {
    function test_Constructor_SetsRolesAndConstants() public view {
        assertEq(address(lc.token()), address(token));
        assertEq(lc.opener(), opener);
        assertEq(lc.agent(), agent);
        assertEq(lc.proposer(), proposer);
        assertEq(lc.owner(), owner);
        assertEq(lc.CHALLENGE_WINDOW(), WINDOW);
        assertEq(lc.MAX_STAKE_PER_WALLET(), 100e18);
        assertEq(lc.MAX_POOL(), 5_000e18);
        assertEq(lc.CHALLENGE_BOND(), 10e18);
        assertEq(lc.FEE_BPS(), 200);
        assertEq(lc.marketCount(), 0);
        assertFalse(lc.paused());
    }

    function test_RevertWhen_ConstructorZeroAddress() public {
        vm.expectRevert(LastCall.ZeroAddress.selector);
        new LastCall(address(0), opener, agent, proposer, owner, WINDOW);
        vm.expectRevert(LastCall.ZeroAddress.selector);
        new LastCall(address(token), opener, agent, proposer, address(0), WINDOW);
    }

    function test_RevertWhen_ConstructorZeroWindow() public {
        vm.expectRevert(LastCall.ZeroWindow.selector);
        new LastCall(address(token), opener, agent, proposer, owner, 0);
    }

    function test_RevertWhen_ReadingUnknownMarket() public {
        vm.expectRevert(LastCall.UnknownMarket.selector);
        lc.markets(0);
    }
}

contract LastCallOpenTest is LastCallBase {
    event MarketOpened(
        uint256 indexed id,
        uint64 indexed thesisId,
        LastCall.Kind kind,
        uint32 openingHolders,
        uint32 threshold,
        uint64 closesAt
    );
    event EstimatePosted(uint256 indexed id, uint16 bps, bytes32 reasonsHash);

    function test_OpenMarket_Backers() public {
        uint64 closesAt = uint64(block.timestamp + 72 hours);
        vm.expectEmit(address(lc));
        emit MarketOpened(0, THESIS, LastCall.Kind.Backers, 18, 6, closesAt);
        vm.prank(opener);
        uint256 id = lc.openMarket(THESIS, LastCall.Kind.Backers, 18, 6, closesAt);

        assertEq(id, 0);
        assertEq(lc.marketCount(), 1);
        LastCall.Market memory m = lc.markets(id);
        assertEq(m.thesisId, THESIS);
        assertEq(uint256(m.kind), uint256(LastCall.Kind.Backers));
        assertEq(m.openingHolders, 18);
        assertEq(m.threshold, 6);
        assertEq(m.closesAt, closesAt);
        assertEq(m.estimateBps, 0);
        assertEq(m.yesPool, 0);
        assertEq(m.noPool, 0);
        assertEq(uint256(m.status), uint256(LastCall.Status.Open));
        assertEq(uint256(m.proposed), uint256(LastCall.Outcome.None));
        assertEq(m.answerHash, bytes32(0));
        assertEq(m.challengeEndsAt, 0);
        assertEq(m.challenger, address(0));
    }

    function test_OpenMarket_Reason() public {
        vm.prank(opener);
        uint256 id = lc.openMarket(THESIS, LastCall.Kind.Reason, 0, 0, uint64(block.timestamp + 1 days));
        assertEq(uint256(lc.markets(id).kind), uint256(LastCall.Kind.Reason));
    }

    function test_OpenMarket_IdsIncrement() public {
        assertEq(_open(), 0);
        assertEq(_open(), 1);
        assertEq(lc.marketCount(), 2);
    }

    function test_RevertWhen_OpenMarketNotOpener() public {
        vm.expectRevert(LastCall.NotOpener.selector);
        vm.prank(alice);
        lc.openMarket(THESIS, LastCall.Kind.Backers, 12, 4, uint64(block.timestamp + 1 days));
    }

    function test_RevertWhen_OpenMarketClosesInPast() public {
        vm.expectRevert(LastCall.BadParams.selector);
        vm.prank(opener);
        lc.openMarket(THESIS, LastCall.Kind.Backers, 12, 4, uint64(block.timestamp));
    }

    function test_RevertWhen_OpenBackersWithZeroThreshold() public {
        vm.expectRevert(LastCall.BadParams.selector);
        vm.prank(opener);
        lc.openMarket(THESIS, LastCall.Kind.Backers, 12, 0, uint64(block.timestamp + 1 days));
    }

    function test_RevertWhen_OpenBackersWithThresholdAboveHolders() public {
        vm.expectRevert(LastCall.BadParams.selector);
        vm.prank(opener);
        lc.openMarket(THESIS, LastCall.Kind.Backers, 12, 13, uint64(block.timestamp + 1 days));
    }

    function test_RevertWhen_OpenReasonWithHolders() public {
        vm.expectRevert(LastCall.BadParams.selector);
        vm.prank(opener);
        lc.openMarket(THESIS, LastCall.Kind.Reason, 12, 4, uint64(block.timestamp + 1 days));
    }

    function test_RevertWhen_OpenMarketWhilePaused() public {
        vm.prank(owner);
        lc.pause();
        vm.expectRevert(LastCall.IsPaused.selector);
        vm.prank(opener);
        lc.openMarket(THESIS, LastCall.Kind.Backers, 12, 4, uint64(block.timestamp + 1 days));
    }

    function test_PostEstimate() public {
        uint256 id = _open();
        bytes32 reasons = keccak256("three sentences");
        vm.expectEmit(address(lc));
        emit EstimatePosted(id, 4_300, reasons);
        vm.prank(agent);
        lc.postEstimate(id, 4_300, reasons);
        assertEq(lc.markets(id).estimateBps, 4_300);

        vm.prank(agent);
        lc.postEstimate(id, 10_000, reasons);
        assertEq(lc.markets(id).estimateBps, 10_000);
    }

    function test_RevertWhen_PostEstimateNotAgent() public {
        uint256 id = _open();
        vm.expectRevert(LastCall.NotAgent.selector);
        vm.prank(opener);
        lc.postEstimate(id, 5_000, bytes32(0));
    }

    function test_RevertWhen_PostEstimateAbove10000() public {
        uint256 id = _open();
        vm.expectRevert(LastCall.BadBps.selector);
        vm.prank(agent);
        lc.postEstimate(id, 10_001, bytes32(0));
    }

    function test_RevertWhen_PostEstimateAfterProposal() public {
        uint256 id = _open();
        _closeAndPropose(id, LastCall.Outcome.Yes);
        vm.expectRevert(LastCall.NotOpen.selector);
        vm.prank(agent);
        lc.postEstimate(id, 5_000, bytes32(0));
    }

    function test_RevertWhen_PostEstimateUnknownMarket() public {
        vm.expectRevert(LastCall.UnknownMarket.selector);
        vm.prank(agent);
        lc.postEstimate(7, 5_000, bytes32(0));
    }
}

contract LastCallStakeTest is LastCallBase {
    event Staked(uint256 indexed id, address indexed who, bool yes, uint256 amount);

    function test_Stake_YesAndNo() public {
        uint256 id = _open();
        vm.expectEmit(address(lc));
        emit Staked(id, alice, true, 30e18);
        _stake(alice, id, true, 30e18);
        _stake(alice, id, false, 20e18);
        _stake(bob, id, false, 5e18);

        (uint256 y, uint256 n) = lc.stakeOf(id, alice);
        assertEq(y, 30e18);
        assertEq(n, 20e18);
        LastCall.Market memory m = lc.markets(id);
        assertEq(m.yesPool, 30e18);
        assertEq(m.noPool, 25e18);
        assertEq(token.balanceOf(alice), 950e18);
        assertEq(token.balanceOf(address(lc)), 55e18);
    }

    function test_Stake_JustBeforeClose() public {
        uint256 id = _open();
        vm.warp(lc.markets(id).closesAt - 1);
        _stake(alice, id, true, 1e18);
        assertEq(lc.markets(id).yesPool, 1e18);
    }

    function test_RevertWhen_StakeAtClose() public {
        uint256 id = _open();
        vm.warp(lc.markets(id).closesAt);
        vm.expectRevert(LastCall.MarketClosed.selector);
        vm.prank(alice);
        lc.stake(id, true, 1e18);
    }

    function test_RevertWhen_StakeAfterClose() public {
        uint256 id = _open();
        vm.warp(lc.markets(id).closesAt + 1 hours);
        vm.expectRevert(LastCall.MarketClosed.selector);
        vm.prank(alice);
        lc.stake(id, true, 1e18);
    }

    function test_RevertWhen_StakeAfterProposal() public {
        uint256 id = _open();
        _closeAndPropose(id, LastCall.Outcome.Yes);
        vm.expectRevert(LastCall.NotOpen.selector);
        vm.prank(alice);
        lc.stake(id, true, 1e18);
    }

    function test_RevertWhen_StakeZero() public {
        uint256 id = _open();
        vm.expectRevert(LastCall.ZeroAmount.selector);
        vm.prank(alice);
        lc.stake(id, true, 0);
    }

    function test_RevertWhen_StakeUnknownMarket() public {
        vm.expectRevert(LastCall.UnknownMarket.selector);
        vm.prank(alice);
        lc.stake(3, true, 1e18);
    }

    function test_Stake_WalletCapExactlyReached() public {
        uint256 id = _open();
        _stake(alice, id, true, 60e18);
        _stake(alice, id, false, 40e18);
        (uint256 y, uint256 n) = lc.stakeOf(id, alice);
        assertEq(y + n, 100e18);
    }

    function test_RevertWhen_StakeOverWalletCapAcrossSides() public {
        uint256 id = _open();
        _stake(alice, id, true, 60e18);
        _stake(alice, id, false, 40e18);
        vm.expectRevert(LastCall.WalletCapExceeded.selector);
        vm.prank(alice);
        lc.stake(id, true, 1);
    }

    function test_RevertWhen_StakeOverWalletCapInOneCall() public {
        uint256 id = _open();
        vm.expectRevert(LastCall.WalletCapExceeded.selector);
        vm.prank(alice);
        lc.stake(id, true, 100e18 + 1);
    }

    function test_WalletCapIsPerMarket() public {
        uint256 a = _open();
        uint256 b = _open();
        _stake(alice, a, true, 100e18);
        _stake(alice, b, true, 100e18);
        assertEq(lc.markets(b).yesPool, 100e18);
    }

    function test_RevertWhen_StakeOverPoolCap() public {
        uint256 id = _open();
        for (uint256 i; i < 50; i++) {
            address w = address(uint160(0x1000 + i));
            _fund(w);
            _stake(w, id, true, 100e18);
        }
        assertEq(lc.markets(id).yesPool, 5_000e18);
        vm.expectRevert(LastCall.PoolCapExceeded.selector);
        vm.prank(alice);
        lc.stake(id, true, 1);
        // The cap is per side: the NO pool still takes stakes.
        _stake(alice, id, false, 1e18);
        assertEq(lc.markets(id).noPool, 1e18);
    }

    function test_RevertWhen_StakeWhilePaused() public {
        uint256 id = _open();
        vm.prank(owner);
        lc.pause();
        vm.expectRevert(LastCall.IsPaused.selector);
        vm.prank(alice);
        lc.stake(id, true, 1e18);
    }

    function test_RevertWhen_StakeWithoutAllowance() public {
        uint256 id = _open();
        address nobody = makeAddr("nobody");
        vm.prank(nobody);
        token.faucet();
        vm.expectRevert(TestToken.InsufficientAllowance.selector);
        vm.prank(nobody);
        lc.stake(id, true, 1e18);
    }
}

contract LastCallProposeTest is LastCallBase {
    event Proposed(
        uint256 indexed id, LastCall.Outcome outcome, bytes32 answerHash, string answerUri, uint64 challengeEndsAt
    );
    event Challenged(uint256 indexed id, address indexed challenger);
    event ChallengeResolved(uint256 indexed id, bool confirmed);
    event Settled(uint256 indexed id, LastCall.Outcome outcome);

    function test_Propose() public {
        uint256 id = _open();
        vm.warp(lc.markets(id).closesAt);
        uint64 endsAt = uint64(block.timestamp) + WINDOW;
        vm.expectEmit(address(lc));
        emit Proposed(id, LastCall.Outcome.No, ANSWER, URI, endsAt);
        vm.prank(proposer);
        lc.propose(id, LastCall.Outcome.No, ANSWER, URI);

        LastCall.Market memory m = lc.markets(id);
        assertEq(uint256(m.status), uint256(LastCall.Status.Proposed));
        assertEq(uint256(m.proposed), uint256(LastCall.Outcome.No));
        assertEq(m.answerHash, ANSWER);
        assertEq(m.challengeEndsAt, endsAt);
    }

    function test_RevertWhen_ProposeNotProposer() public {
        uint256 id = _open();
        vm.warp(lc.markets(id).closesAt);
        vm.expectRevert(LastCall.NotProposer.selector);
        vm.prank(opener);
        lc.propose(id, LastCall.Outcome.Yes, ANSWER, URI);
    }

    function test_RevertWhen_ProposeBeforeClose() public {
        uint256 id = _open();
        vm.warp(lc.markets(id).closesAt - 1);
        vm.expectRevert(LastCall.NotClosed.selector);
        vm.prank(proposer);
        lc.propose(id, LastCall.Outcome.Yes, ANSWER, URI);
    }

    function test_RevertWhen_ProposeOutcomeNone() public {
        uint256 id = _open();
        vm.warp(lc.markets(id).closesAt);
        vm.expectRevert(LastCall.BadOutcome.selector);
        vm.prank(proposer);
        lc.propose(id, LastCall.Outcome.None, ANSWER, URI);
    }

    function test_RevertWhen_ProposeTwice() public {
        uint256 id = _open();
        _closeAndPropose(id, LastCall.Outcome.Yes);
        vm.expectRevert(LastCall.NotOpen.selector);
        vm.prank(proposer);
        lc.propose(id, LastCall.Outcome.No, ANSWER, URI);
    }

    function test_RevertWhen_ProposeWhilePaused() public {
        uint256 id = _open();
        vm.warp(lc.markets(id).closesAt);
        vm.prank(owner);
        lc.pause();
        vm.expectRevert(LastCall.IsPaused.selector);
        vm.prank(proposer);
        lc.propose(id, LastCall.Outcome.Yes, ANSWER, URI);
    }

    function test_RevertWhen_ProposeUnknownMarket() public {
        vm.expectRevert(LastCall.UnknownMarket.selector);
        vm.prank(proposer);
        lc.propose(9, LastCall.Outcome.Yes, ANSWER, URI);
    }

    function test_Challenge_PostsBond() public {
        uint256 id = _open();
        _closeAndPropose(id, LastCall.Outcome.Yes);
        vm.warp(lc.markets(id).challengeEndsAt - 1);
        vm.expectEmit(address(lc));
        emit Challenged(id, challenger);
        vm.prank(challenger);
        lc.challenge(id);

        LastCall.Market memory m = lc.markets(id);
        assertEq(uint256(m.status), uint256(LastCall.Status.Challenged));
        assertEq(m.challenger, challenger);
        assertEq(token.balanceOf(challenger), 990e18);
        assertEq(token.balanceOf(address(lc)), 10e18);
    }

    function test_RevertWhen_ChallengeAtWindowEnd() public {
        uint256 id = _open();
        _closeAndPropose(id, LastCall.Outcome.Yes);
        _passWindow(id);
        vm.expectRevert(LastCall.WindowClosed.selector);
        vm.prank(challenger);
        lc.challenge(id);
    }

    function test_RevertWhen_ChallengeOpenMarket() public {
        uint256 id = _open();
        vm.expectRevert(LastCall.NotProposed.selector);
        vm.prank(challenger);
        lc.challenge(id);
    }

    function test_RevertWhen_ChallengeTwice() public {
        uint256 id = _open();
        _closeAndPropose(id, LastCall.Outcome.Yes);
        vm.prank(challenger);
        lc.challenge(id);
        vm.expectRevert(LastCall.NotProposed.selector);
        vm.prank(alice);
        lc.challenge(id);
    }

    function test_RevertWhen_ChallengeWithoutBondTokens() public {
        uint256 id = _open();
        _closeAndPropose(id, LastCall.Outcome.Yes);
        address broke = makeAddr("broke");
        vm.prank(broke);
        token.approve(address(lc), type(uint256).max);
        vm.expectRevert(TestToken.InsufficientBalance.selector);
        vm.prank(broke);
        lc.challenge(id);
    }

    function test_RevertWhen_ResolveChallengeNotProposer() public {
        uint256 id = _open();
        _closeAndPropose(id, LastCall.Outcome.Yes);
        vm.prank(challenger);
        lc.challenge(id);
        vm.expectRevert(LastCall.NotProposer.selector);
        vm.prank(owner);
        lc.resolveChallenge(id, true);
    }

    function test_RevertWhen_ResolveChallengeNotChallenged() public {
        uint256 id = _open();
        _closeAndPropose(id, LastCall.Outcome.Yes);
        vm.expectRevert(LastCall.NotChallenged.selector);
        vm.prank(proposer);
        lc.resolveChallenge(id, true);
    }

    function test_ChallengeConfirmed_BondToFeePoolAndSettles() public {
        uint256 id = _open();
        _stake(alice, id, true, 50e18);
        _stake(bob, id, false, 50e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        vm.prank(challenger);
        lc.challenge(id);

        vm.expectEmit(address(lc));
        emit ChallengeResolved(id, true);
        vm.expectEmit(address(lc));
        emit Settled(id, LastCall.Outcome.Yes);
        vm.prank(proposer);
        lc.resolveChallenge(id, true);

        assertEq(_status(id), uint256(LastCall.Status.Settled));
        // fee 1 (2% of 50) + bond 10
        assertEq(lc.feePool(), 11e18);
        assertEq(token.balanceOf(challenger), 990e18);
        assertEq(_claim(alice, id), 99e18);
        assertEq(token.balanceOf(address(lc)), lc.feePool());
    }

    function test_ChallengeUpheld_RefundsAndPaysCappedReward() public {
        // Build a fee pool larger than the bond from an earlier market: 2% of 1,000 = 20.
        uint256 first = _open();
        for (uint256 i; i < 10; i++) {
            address w = address(uint160(0x2000 + i));
            _fund(w);
            _stake(w, first, false, 100e18);
        }
        _stake(alice, first, true, 10e18);
        _closeAndPropose(first, LastCall.Outcome.Yes);
        _passWindow(first);
        lc.settle(first);
        assertEq(lc.feePool(), 20e18);

        uint256 id = _open();
        _stake(alice, id, true, 40e18);
        _stake(bob, id, false, 60e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        vm.prank(challenger);
        lc.challenge(id);
        vm.prank(proposer);
        lc.resolveChallenge(id, false);

        assertEq(_status(id), uint256(LastCall.Status.Refunding));
        // bond back + reward capped at the bond
        assertEq(token.balanceOf(challenger), 1_010e18);
        assertEq(lc.feePool(), 10e18);
        assertEq(_refund(alice, id), 40e18);
        assertEq(_refund(bob, id), 60e18);
    }

    function test_ChallengeUpheld_RewardLimitedByFeePool() public {
        uint256 id = _open();
        _stake(alice, id, true, 40e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        vm.prank(challenger);
        lc.challenge(id);
        vm.prank(proposer);
        lc.resolveChallenge(id, false);
        // empty fee pool: bond back, no reward
        assertEq(token.balanceOf(challenger), 1_000e18);
        assertEq(lc.feePool(), 0);
        assertEq(_refund(alice, id), 40e18);
        assertEq(token.balanceOf(address(lc)), 0);
    }

    function test_RevertWhen_ClaimOnUpheldChallenge() public {
        uint256 id = _open();
        _stake(alice, id, true, 40e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        vm.prank(challenger);
        lc.challenge(id);
        vm.prank(proposer);
        lc.resolveChallenge(id, false);
        vm.expectRevert(LastCall.NotClaimable.selector);
        vm.prank(alice);
        lc.claim(id);
    }

    function test_ChallengedMarketDoesNotSettleAfterWindow() public {
        uint256 id = _open();
        _stake(alice, id, true, 40e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        vm.prank(challenger);
        lc.challenge(id);
        _passWindow(id);
        vm.expectRevert(LastCall.NotClaimable.selector);
        vm.prank(alice);
        lc.claim(id);
        vm.expectRevert(LastCall.NotProposed.selector);
        lc.settle(id);
    }

    function test_Settle_AfterWindow() public {
        uint256 id = _open();
        _closeAndPropose(id, LastCall.Outcome.No);
        _passWindow(id);
        vm.expectEmit(address(lc));
        emit Settled(id, LastCall.Outcome.No);
        vm.prank(erin);
        lc.settle(id);
        // no stakes at all: winning pool 0 -> refunding
        assertEq(_status(id), uint256(LastCall.Status.Refunding));
    }

    function test_RevertWhen_SettleDuringWindow() public {
        uint256 id = _open();
        _closeAndPropose(id, LastCall.Outcome.No);
        vm.warp(lc.markets(id).challengeEndsAt - 1);
        vm.expectRevert(LastCall.WindowOpen.selector);
        lc.settle(id);
    }

    function test_RevertWhen_SettleOpenMarket() public {
        uint256 id = _open();
        vm.expectRevert(LastCall.NotProposed.selector);
        lc.settle(id);
    }

    function test_RevertWhen_SettleTwice() public {
        uint256 id = _open();
        _stake(alice, id, false, 1e18);
        _closeAndPropose(id, LastCall.Outcome.No);
        _passWindow(id);
        lc.settle(id);
        vm.expectRevert(LastCall.NotProposed.selector);
        lc.settle(id);
    }
}

contract LastCallPayoutTest is LastCallBase {
    event Claimed(uint256 indexed id, address indexed who, uint256 amount);
    event Refunded(uint256 indexed id, address indexed who, uint256 amount);

    /// YES: alice 60, bob 40 (100). NO: carol 100, dave 100 (200).
    /// fee = 2% of 200 = 4. Winners split 196: alice +117.6, bob +78.4.
    function test_Payout_YesWinsTwoStakersEachSide() public {
        uint256 id = _open();
        _stake(alice, id, true, 60e18);
        _stake(bob, id, true, 40e18);
        _stake(carol, id, false, 100e18);
        _stake(dave, id, false, 100e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        _passWindow(id);

        vm.expectEmit(address(lc));
        emit Claimed(id, alice, 177.6e18);
        assertEq(_claim(alice, id), 177.6e18);
        assertEq(_claim(bob, id), 118.4e18);
        assertEq(lc.feePool(), 4e18);
        assertEq(token.balanceOf(address(lc)), 4e18);
        assertEq(token.balanceOf(alice), 1_000e18 - 60e18 + 177.6e18);
        assertEq(token.balanceOf(carol), 900e18);
    }

    /// NO wins with three winners; a staker on both sides only collects the winning side.
    function test_Payout_NoWinsThreeStakersAndHedger() public {
        uint256 id = _open();
        _stake(alice, id, true, 100e18);
        _stake(bob, id, true, 50e18);
        _stake(carol, id, false, 30e18);
        _stake(dave, id, false, 20e18);
        _stake(erin, id, false, 25e18);
        _stake(erin, id, true, 25e18); // hedger
        // yes 175, no 75; fee 3.5; distributable 171.5
        _closeAndPropose(id, LastCall.Outcome.No);
        _passWindow(id);

        assertEq(_claim(carol, id), 30e18 + 68.6e18); // 30/75 * 171.5
        assertEq(_claim(dave, id), 20e18 + 45.733333333333333333e18); // floor(20/75 * 171.5)
        assertEq(_claim(erin, id), 25e18 + 57.166666666666666667e18); // remainder
        assertEq(lc.feePool(), 3.5e18);
        assertEq(token.balanceOf(address(lc)), 3.5e18);

        vm.expectRevert(LastCall.NothingToClaim.selector);
        vm.prank(alice);
        lc.claim(id);
    }

    /// Odd wei amounts: the last claimer collects the rounding remainder, nothing is left.
    function test_Payout_RoundingRemainderGoesToLastClaimer() public {
        uint256 id = _open();
        _stake(alice, id, true, 3);
        _stake(bob, id, true, 3);
        _stake(carol, id, true, 3);
        _stake(dave, id, false, 100);
        // fee = 2, distributable 98, each 3/9 * 98 = 32.67 -> 32, 32, 34
        _closeAndPropose(id, LastCall.Outcome.Yes);
        _passWindow(id);
        assertEq(_claim(bob, id), 3 + 32);
        assertEq(_claim(alice, id), 3 + 32);
        assertEq(_claim(carol, id), 3 + 34);
        assertEq(token.balanceOf(address(lc)), lc.feePool());
        assertEq(lc.feePool(), 2);
    }

    function test_Payout_EmptyLosingPoolReturnsStake() public {
        uint256 id = _open();
        _stake(alice, id, true, 10e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        _passWindow(id);
        assertEq(_claim(alice, id), 10e18);
        assertEq(lc.feePool(), 0);
    }

    function test_Claim_SettlesProposedMarketPastWindow() public {
        uint256 id = _open();
        _stake(alice, id, true, 10e18);
        _stake(bob, id, false, 10e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        _passWindow(id);
        assertEq(_status(id), uint256(LastCall.Status.Proposed));
        assertEq(_claim(alice, id), 19.8e18);
        assertEq(_status(id), uint256(LastCall.Status.Settled));
    }

    function test_RevertWhen_ClaimTwice() public {
        uint256 id = _open();
        _stake(alice, id, true, 10e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        _passWindow(id);
        _claim(alice, id);
        vm.expectRevert(LastCall.AlreadyClaimed.selector);
        vm.prank(alice);
        lc.claim(id);
    }

    function test_RevertWhen_ClaimDuringWindow() public {
        uint256 id = _open();
        _stake(alice, id, true, 10e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        vm.warp(lc.markets(id).challengeEndsAt - 1);
        vm.expectRevert(LastCall.NotClaimable.selector);
        vm.prank(alice);
        lc.claim(id);
    }

    function test_RevertWhen_ClaimOpenMarket() public {
        uint256 id = _open();
        _stake(alice, id, true, 10e18);
        vm.expectRevert(LastCall.NotClaimable.selector);
        vm.prank(alice);
        lc.claim(id);
    }

    function test_RevertWhen_ClaimByLoser() public {
        uint256 id = _open();
        _stake(alice, id, true, 10e18);
        _stake(bob, id, false, 10e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        _passWindow(id);
        vm.expectRevert(LastCall.NothingToClaim.selector);
        vm.prank(bob);
        lc.claim(id);
    }

    function test_RevertWhen_ClaimUnknownMarket() public {
        vm.expectRevert(LastCall.UnknownMarket.selector);
        vm.prank(alice);
        lc.claim(5);
    }

    function test_ZeroWinningPool_EveryoneRefunded() public {
        uint256 id = _open();
        _stake(alice, id, false, 30e18);
        _stake(bob, id, false, 70e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        _passWindow(id);

        vm.expectRevert(LastCall.NotClaimable.selector);
        vm.prank(alice);
        lc.claim(id);
        assertEq(_status(id), uint256(LastCall.Status.Proposed)); // the revert rolled back settlement

        vm.expectEmit(address(lc));
        emit Refunded(id, alice, 30e18);
        assertEq(_refund(alice, id), 30e18); // refund settles first
        assertEq(_status(id), uint256(LastCall.Status.Refunding));
        assertEq(_refund(bob, id), 70e18);
        assertEq(lc.feePool(), 0);
        assertEq(token.balanceOf(address(lc)), 0);
    }

    function test_InvalidOutcome_RefundsBothSides() public {
        uint256 id = _open();
        _stake(alice, id, true, 30e18);
        _stake(alice, id, false, 10e18);
        _stake(bob, id, false, 70e18);
        _closeAndPropose(id, LastCall.Outcome.Invalid);
        _passWindow(id);

        assertEq(_refund(alice, id), 40e18);
        assertEq(_status(id), uint256(LastCall.Status.Settled));
        assertEq(uint256(lc.markets(id).proposed), uint256(LastCall.Outcome.Invalid));
        vm.expectRevert(LastCall.NotClaimable.selector);
        vm.prank(bob);
        lc.claim(id);
        assertEq(_refund(bob, id), 70e18);
        assertEq(token.balanceOf(address(lc)), 0);
    }

    function test_RevertWhen_RefundTwice() public {
        uint256 id = _open();
        _stake(alice, id, true, 30e18);
        _closeAndPropose(id, LastCall.Outcome.Invalid);
        _passWindow(id);
        _refund(alice, id);
        vm.expectRevert(LastCall.AlreadyClaimed.selector);
        vm.prank(alice);
        lc.refund(id);
    }

    function test_RevertWhen_RefundWithNoStake() public {
        uint256 id = _open();
        _stake(alice, id, true, 30e18);
        _closeAndPropose(id, LastCall.Outcome.Invalid);
        _passWindow(id);
        vm.expectRevert(LastCall.NothingToRefund.selector);
        vm.prank(bob);
        lc.refund(id);
    }

    function test_RevertWhen_RefundSettledMarketWithWinners() public {
        uint256 id = _open();
        _stake(alice, id, true, 30e18);
        _stake(bob, id, false, 30e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        _passWindow(id);
        vm.expectRevert(LastCall.NotRefundable.selector);
        vm.prank(bob);
        lc.refund(id);
    }

    function test_RevertWhen_RefundOpenMarketNotPaused() public {
        uint256 id = _open();
        _stake(alice, id, true, 30e18);
        vm.expectRevert(LastCall.NotRefundable.selector);
        vm.prank(alice);
        lc.refund(id);
    }

    function test_RevertWhen_RefundDuringWindow() public {
        uint256 id = _open();
        _stake(alice, id, true, 30e18);
        _closeAndPropose(id, LastCall.Outcome.Invalid);
        vm.expectRevert(LastCall.NotRefundable.selector);
        vm.prank(alice);
        lc.refund(id);
    }
}

contract LastCallPauseTest is LastCallBase {
    event Paused();
    event Unpaused();

    function test_PauseAndUnpause() public {
        vm.expectEmit(address(lc));
        emit Paused();
        vm.prank(owner);
        lc.pause();
        assertTrue(lc.paused());
        vm.expectEmit(address(lc));
        emit Unpaused();
        vm.prank(owner);
        lc.unpause();
        assertFalse(lc.paused());
    }

    function test_RevertWhen_PauseNotOwner() public {
        vm.expectRevert(LastCall.NotOwner.selector);
        vm.prank(proposer);
        lc.pause();
    }

    function test_RevertWhen_UnpauseNotOwner() public {
        vm.prank(owner);
        lc.pause();
        vm.expectRevert(LastCall.NotOwner.selector);
        vm.prank(alice);
        lc.unpause();
    }

    function test_RevertWhen_PauseTwice() public {
        vm.prank(owner);
        lc.pause();
        vm.expectRevert(LastCall.IsPaused.selector);
        vm.prank(owner);
        lc.pause();
    }

    function test_RevertWhen_UnpauseNotPaused() public {
        vm.expectRevert(LastCall.NotPaused.selector);
        vm.prank(owner);
        lc.unpause();
    }

    function test_Pause_OpenMarketRefundsAndPoolsShrink() public {
        uint256 id = _open();
        _stake(alice, id, true, 30e18);
        _stake(alice, id, false, 5e18);
        _stake(bob, id, false, 20e18);
        vm.prank(owner);
        lc.pause();

        assertEq(_refund(alice, id), 35e18);
        (uint256 y, uint256 n) = lc.stakeOf(id, alice);
        assertEq(y + n, 0);
        LastCall.Market memory m = lc.markets(id);
        assertEq(m.yesPool, 0);
        assertEq(m.noPool, 20e18);

        vm.expectRevert(LastCall.NothingToRefund.selector);
        vm.prank(alice);
        lc.refund(id);
    }

    function test_Pause_ClosedButUnproposedMarketRefunds() public {
        uint256 id = _open();
        _stake(alice, id, true, 30e18);
        vm.warp(lc.markets(id).closesAt + 1 days);
        vm.prank(owner);
        lc.pause();
        assertEq(_refund(alice, id), 30e18);
    }

    function test_Pause_DoesNotTouchSettledMarkets() public {
        uint256 id = _open();
        _stake(alice, id, true, 30e18);
        _stake(bob, id, false, 30e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        _passWindow(id);
        vm.prank(owner);
        lc.pause();
        vm.expectRevert(LastCall.NotRefundable.selector);
        vm.prank(alice);
        lc.refund(id);
        // claims still work while paused
        assertEq(_claim(alice, id), 59.4e18);
    }

    function test_Unpause_MarketContinuesAfterRefunds() public {
        uint256 id = _open();
        _stake(alice, id, true, 30e18);
        _stake(bob, id, false, 20e18);
        vm.prank(owner);
        lc.pause();
        _refund(alice, id);
        vm.prank(owner);
        lc.unpause();

        _stake(carol, id, true, 10e18);
        _closeAndPropose(id, LastCall.Outcome.Yes);
        _passWindow(id);
        assertEq(_claim(carol, id), 10e18 + 19.6e18);
        vm.expectRevert(LastCall.NothingToClaim.selector);
        vm.prank(alice);
        lc.claim(id);
        assertEq(token.balanceOf(address(lc)), lc.feePool());
    }
}

/// A token that calls back into LastCall on transfer, to prove the guard holds.
contract ReentrantToken {
    mapping(address => uint256) public balanceOf;
    LastCall public target;
    bool public armed;

    function setTarget(LastCall t) external {
        target = t;
    }

    function arm() external {
        armed = true;
    }

    function mint(address to, uint256 v) external {
        balanceOf[to] += v;
    }

    function transferFrom(address from, address to, uint256 v) external returns (bool) {
        balanceOf[from] -= v;
        balanceOf[to] += v;
        return true;
    }

    function transfer(address to, uint256 v) external returns (bool) {
        balanceOf[msg.sender] -= v;
        balanceOf[to] += v;
        if (armed) {
            armed = false;
            target.claim(0);
        }
        return true;
    }
}

contract LastCallReentrancyTest is Test {
    function test_RevertWhen_ClaimReentersThroughToken() public {
        vm.warp(1_700_000_000);
        ReentrantToken t = new ReentrantToken();
        address opener = makeAddr("opener");
        address proposer = makeAddr("proposer");
        LastCall lc = new LastCall(address(t), opener, opener, proposer, opener, 1 hours);
        t.setTarget(lc);
        address alice = makeAddr("alice");
        t.mint(alice, 100e18);

        vm.prank(opener);
        lc.openMarket(1, LastCall.Kind.Reason, 0, 0, uint64(block.timestamp + 1 hours));
        vm.prank(alice);
        lc.stake(0, true, 10e18);
        vm.warp(block.timestamp + 1 hours);
        vm.prank(proposer);
        lc.propose(0, LastCall.Outcome.Yes, bytes32(0), "");
        vm.warp(block.timestamp + 1 hours);

        t.arm();
        vm.expectRevert(LastCall.Reentrancy.selector);
        vm.prank(alice);
        lc.claim(0);
    }
}

/// Money never appears from nowhere: paid out + fee pool + left in the contract == staked.
contract LastCallFuzzTest is LastCallBase {
    function testFuzz_ConservationAcrossOutcomes(uint256[8] memory amounts, uint8 sides, uint8 outcomeSeed)
        public
    {
        uint256 id = _open();
        address[] memory who = new address[](8);
        uint256 staked;
        uint256 startBal;
        for (uint256 i; i < 8; i++) {
            who[i] = address(uint160(0x5000 + i));
            _fund(who[i]);
            startBal += token.balanceOf(who[i]);
            uint256 amt = bound(amounts[i], 0, 100e18);
            if (amt == 0) continue;
            _stake(who[i], id, (sides >> i) & 1 == 1, amt);
            staked += amt;
        }

        LastCall.Outcome outcome = LastCall.Outcome(1 + (outcomeSeed % 3));
        _closeAndPropose(id, outcome);
        _passWindow(id);
        lc.settle(id);

        uint256 paid;
        LastCall.Market memory m = lc.markets(id);
        bool refunding =
            m.status == LastCall.Status.Refunding || (outcome == LastCall.Outcome.Invalid);
        for (uint256 i; i < 8; i++) {
            (uint256 y, uint256 n) = lc.stakeOf(id, who[i]);
            if (refunding) {
                if (y + n == 0) continue;
                paid += _refund(who[i], id);
            } else {
                uint256 mine = outcome == LastCall.Outcome.Yes ? y : n;
                if (mine == 0) continue;
                paid += _claim(who[i], id);
            }
        }

        uint256 left = token.balanceOf(address(lc));
        assertLe(paid + lc.feePool(), staked);
        assertEq(paid + left, staked);
        // nothing stranded beyond the fee pool once everyone has collected
        assertEq(left, lc.feePool());
        if (refunding) assertEq(paid, staked);
        // user balances in total only lost the fee
        uint256 endBal;
        for (uint256 i; i < 8; i++) {
            endBal += token.balanceOf(who[i]);
        }
        assertEq(startBal - endBal, lc.feePool());
    }
}
