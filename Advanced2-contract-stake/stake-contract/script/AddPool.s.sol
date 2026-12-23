// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console2} from "forge-std/Script.sol";

import {MetaNodeStake} from "../contracts/MetaNodeStake.sol";
import {TestERC20} from "../contracts/TestERC20.sol";

/// @notice 替代 hardhat-legacy/scripts/addPool.js 与 scripts/addERC20Pool.js
///
/// - 合约还没有池子时：添加 ETH 池（pid 0，合约要求第一个池子必须是 ETH）
/// - 已有 ETH 池时：添加 ERC20 池；若未设置 POOL_TOKEN，则先部署一个 TestERC20（100 万 TST）
///
/// 环境变量（.env）：
///   STAKE_PROXY      必填，MetaNodeStake 代理地址
///   POOL_TOKEN       可选，ERC20 质押代币地址
///   POOL_WEIGHT      可选，默认 500
///   MIN_DEPOSIT      可选，默认 ETH 池 100 wei / ERC20 池 1e18（与原脚本一致）
///   UNSTAKE_LOCKED   可选，解质押锁定区块数，默认 20
contract AddPool is Script {
    function run() external {
        MetaNodeStake stake = MetaNodeStake(vm.envAddress("STAKE_PROXY"));
        bool isEthPool = stake.poolLength() == 0;

        uint256 weight = vm.envOr("POOL_WEIGHT", uint256(500));
        uint256 minDeposit = vm.envOr("MIN_DEPOSIT", isEthPool ? uint256(100) : uint256(1 ether));
        uint256 lockedBlocks = vm.envOr("UNSTAKE_LOCKED", uint256(20));
        address poolToken = isEthPool ? address(0) : vm.envOr("POOL_TOKEN", address(0));

        vm.startBroadcast();
        if (!isEthPool && poolToken == address(0)) {
            poolToken = address(new TestERC20("Test Stake Token", "TST", 1_000_000 ether));
            console2.log("TestERC20 deployed              :", poolToken);
        }
        stake.addPool(poolToken, weight, minDeposit, lockedBlocks, true);
        vm.stopBroadcast();

        console2.log("Pool added, token               :", poolToken);
        console2.log("New pid                         :", stake.poolLength() - 1);
    }
}
