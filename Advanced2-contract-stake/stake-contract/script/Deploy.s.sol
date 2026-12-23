// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Upgrades} from "@openzeppelin/foundry-upgrades/Upgrades.sol";

import {MetaNodeStake} from "../contracts/MetaNodeStake.sol";
import {MetaNodeToken} from "../contracts/MetaNode.sol";

/// @notice 替代 hardhat-legacy/scripts/deploy.js + scripts/MetaNodeStake.js + ignition/modules/MetaNode.js
///
/// 流程：
///   1. 部署 MetaNodeToken（若设置了 METANODE_TOKEN 则复用已有地址）
///   2. 以 UUPS 代理方式部署 MetaNodeStake（部署前自动做升级安全校验）
///   3. 新部署 token 时，把 deployer 持有的全部 MetaNode 转入质押合约作为奖励池
///   4. 写入 deployments/<chainId>.json
///
/// 可选环境变量（.env）：
///   METANODE_TOKEN        已部署的 MetaNode 地址，不填则新部署
///   START_BLOCK           质押开始区块，默认当前区块
///   END_BLOCK             质押结束区块，默认 999999999999（与原 deploy.js 一致）
///   METANODE_PER_BLOCK    每区块奖励（wei），默认 1e18
///
/// 用法见 README.md。
contract Deploy is Script {
    function run() external returns (address token, address proxy, address implementation) {
        uint256 startBlock = vm.envOr("START_BLOCK", block.number);
        uint256 endBlock = vm.envOr("END_BLOCK", uint256(999_999_999_999));
        uint256 metaNodePerBlock = vm.envOr("METANODE_PER_BLOCK", uint256(1 ether));
        token = vm.envOr("METANODE_TOKEN", address(0));
        bool deployToken = token == address(0);

        vm.startBroadcast();
        (, address deployer,) = vm.readCallers();

        if (deployToken) {
            token = address(new MetaNodeToken());
        }

        proxy = Upgrades.deployUUPSProxy(
            "MetaNodeStake.sol",
            abi.encodeCall(MetaNodeStake.initialize, (IERC20(token), startBlock, endBlock, metaNodePerBlock))
        );

        if (deployToken) {
            uint256 amount = IERC20(token).balanceOf(deployer);
            IERC20(token).transfer(proxy, amount);
        }
        vm.stopBroadcast();

        implementation = Upgrades.getImplementationAddress(proxy);

        console2.log("Deployer                        :", deployer);
        console2.log("MetaNodeToken                   :", token);
        console2.log("MetaNodeStake (proxy)           :", proxy);
        console2.log("MetaNodeStake (implementation)  :", implementation);
        console2.log("MetaNode balance of stake       :", IERC20(token).balanceOf(proxy));

        _writeDeployment(token, proxy, implementation, startBlock, endBlock, metaNodePerBlock);
    }

    function _writeDeployment(
        address token,
        address proxy,
        address implementation,
        uint256 startBlock,
        uint256 endBlock,
        uint256 metaNodePerBlock
    ) internal {
        string memory key = "deployment";
        vm.serializeUint(key, "chainId", block.chainid);
        vm.serializeAddress(key, "MetaNodeToken", token);
        vm.serializeAddress(key, "MetaNodeStakeProxy", proxy);
        vm.serializeAddress(key, "MetaNodeStakeImplementation", implementation);
        vm.serializeUint(key, "startBlock", startBlock);
        vm.serializeUint(key, "endBlock", endBlock);
        string memory json = vm.serializeUint(key, "metaNodePerBlock", metaNodePerBlock);

        vm.createDir("deployments", true);
        string memory path = string.concat("deployments/", vm.toString(block.chainid), ".json");
        vm.writeJson(json, path);
        console2.log("Deployment saved to             :", path);
    }
}
