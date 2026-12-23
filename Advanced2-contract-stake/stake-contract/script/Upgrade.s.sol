// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console2} from "forge-std/Script.sol";
import {Upgrades, Options} from "@openzeppelin/foundry-upgrades/Upgrades.sol";
// 显式引入以便 forge script 编译时将其写入 out/build-info，供 upgrades-core 做存储布局比对
import {MetaNodeStakeLegacy} from "../test/mocks/legacy/MetaNodeStakeLegacy.sol";

/// @notice 将已部署的 UUPS 代理升级到最新的 MetaNodeStake 实现合约。
///
/// 环境变量（.env）：
///   STAKE_PROXY      必填，MetaNodeStake 代理地址
///
/// 用法：
///   STAKE_PROXY=<proxy> forge script script/Upgrade.s.sol --rpc-url sepolia --broadcast --force --verify --account deployer
contract Upgrade is Script {
    function run() external returns (address newImplementation) {
        address proxy = vm.envAddress("STAKE_PROXY");
        address oldImplementation = Upgrades.getImplementationAddress(proxy);

        Options memory opts;
        opts.referenceContract = "MetaNodeStakeLegacy.sol";

        vm.startBroadcast();
        Upgrades.upgradeProxy(proxy, "MetaNodeStake.sol", "", opts);
        vm.stopBroadcast();

        newImplementation = Upgrades.getImplementationAddress(proxy);

        console2.log("MetaNodeStake (proxy)               :", proxy);
        console2.log("Old implementation                  :", oldImplementation);
        console2.log("New implementation                  :", newImplementation);
    }
}
