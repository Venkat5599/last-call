// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {TestToken} from "../src/TestToken.sol";

contract TestTokenTest is Test {
    TestToken token;
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");

    event Transfer(address indexed from, address indexed to, uint256 value);

    function setUp() public {
        vm.warp(1_700_000_000);
        token = new TestToken();
    }

    function test_Metadata() public view {
        assertEq(token.name(), "Last Call Test Token");
        assertEq(token.symbol(), "LCT");
        assertEq(token.decimals(), 18);
        assertEq(token.totalSupply(), 0);
    }

    function test_Faucet_Mints1000ToCaller() public {
        vm.expectEmit(address(token));
        emit Transfer(address(0), alice, 1_000e18);
        vm.prank(alice);
        token.faucet();
        assertEq(token.balanceOf(alice), 1_000e18);
        assertEq(token.totalSupply(), 1_000e18);
        assertEq(token.lastFaucetAt(alice), block.timestamp);
        assertEq(token.nextFaucetAt(alice), block.timestamp + 24 hours);
    }

    function test_NextFaucetAt_ZeroForNewAddress() public view {
        assertEq(token.nextFaucetAt(alice), 0);
    }

    function test_RevertWhen_FaucetWithin24Hours() public {
        vm.prank(alice);
        token.faucet();
        uint256 nextAt = block.timestamp + 24 hours;
        vm.warp(nextAt - 1);
        vm.expectRevert(abi.encodeWithSelector(TestToken.FaucetCooldown.selector, nextAt));
        vm.prank(alice);
        token.faucet();
    }

    function test_Faucet_WorksAgainAfter24Hours() public {
        vm.prank(alice);
        token.faucet();
        vm.warp(block.timestamp + 24 hours);
        vm.prank(alice);
        token.faucet();
        assertEq(token.balanceOf(alice), 2_000e18);
    }

    function test_Faucet_CooldownIsPerAddress() public {
        vm.prank(alice);
        token.faucet();
        vm.prank(bob);
        token.faucet();
        assertEq(token.balanceOf(bob), 1_000e18);
    }

    function test_Transfer() public {
        vm.prank(alice);
        token.faucet();
        vm.prank(alice);
        assertTrue(token.transfer(bob, 10e18));
        assertEq(token.balanceOf(alice), 990e18);
        assertEq(token.balanceOf(bob), 10e18);
    }

    function test_RevertWhen_TransferMoreThanBalance() public {
        vm.expectRevert(TestToken.InsufficientBalance.selector);
        vm.prank(alice);
        token.transfer(bob, 1);
    }

    function test_RevertWhen_TransferToZeroAddress() public {
        vm.prank(alice);
        token.faucet();
        vm.expectRevert(TestToken.ZeroAddress.selector);
        vm.prank(alice);
        token.transfer(address(0), 1);
    }

    function test_ApproveAndTransferFrom() public {
        vm.prank(alice);
        token.faucet();
        vm.prank(alice);
        token.approve(bob, 50e18);
        vm.prank(bob);
        token.transferFrom(alice, bob, 20e18);
        assertEq(token.allowance(alice, bob), 30e18);
        assertEq(token.balanceOf(bob), 20e18);
    }

    function test_TransferFrom_MaxAllowanceIsNotReduced() public {
        vm.prank(alice);
        token.faucet();
        vm.prank(alice);
        token.approve(bob, type(uint256).max);
        vm.prank(bob);
        token.transferFrom(alice, bob, 20e18);
        assertEq(token.allowance(alice, bob), type(uint256).max);
    }

    function test_RevertWhen_TransferFromOverAllowance() public {
        vm.prank(alice);
        token.faucet();
        vm.prank(alice);
        token.approve(bob, 1e18);
        vm.expectRevert(TestToken.InsufficientAllowance.selector);
        vm.prank(bob);
        token.transferFrom(alice, bob, 2e18);
    }
}
