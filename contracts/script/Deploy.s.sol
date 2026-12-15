// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {LastCall} from "../src/LastCall.sol";
import {TestToken} from "../src/TestToken.sol";

/// Deploys TestToken and LastCall.
///
/// Env: OPENER, AGENT, PROPOSER, OWNER (addresses), CHALLENGE_WINDOW (seconds, default 7200).
/// The deployer key is passed with --private-key; it is never read here.
/// On a real broadcast it writes deployments/<chainId>.json.
contract Deploy is Script {
    function run() external returns (LastCall lastCall, TestToken token) {
        address opener = vm.envAddress("OPENER");
        address agent = vm.envAddress("AGENT");
        address proposer = vm.envAddress("PROPOSER");
        address owner = vm.envAddress("OWNER");
        uint64 window = uint64(vm.envOr("CHALLENGE_WINDOW", uint256(2 hours)));
        uint256 startBlock = block.number;

        vm.startBroadcast();
        token = new TestToken();
        lastCall = new LastCall(address(token), opener, agent, proposer, owner, window);
        vm.stopBroadcast();

        console.log("chainId", block.chainid);
        console.log("TestToken", address(token));
        console.log("LastCall", address(lastCall));
        console.log("challenge window (s)", uint256(window));

        if (vm.isContext(VmSafe.ForgeContext.ScriptBroadcast)) {
            _write(lastCall, token, opener, agent, proposer, owner, startBlock);
        } else {
            console.log("dry run: deployments file not written");
        }
    }

    function _write(
        LastCall lastCall,
        TestToken token,
        address opener,
        address agent,
        address proposer,
        address owner,
        uint256 startBlock
    ) internal {
        string memory k = "deployment";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeAddress(k, "lastCall", address(lastCall));
        vm.serializeAddress(k, "token", address(token));
        vm.serializeAddress(k, "opener", opener);
        vm.serializeAddress(k, "agent", agent);
        vm.serializeAddress(k, "proposer", proposer);
        vm.serializeAddress(k, "owner", owner);
        string memory json = vm.serializeUint(k, "blockNumber", startBlock);
        string memory path = string.concat(vm.projectRoot(), "/deployments/", vm.toString(block.chainid), ".json");
        vm.writeJson(json, path);
        console.log("wrote", path);
    }
}
