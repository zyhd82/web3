// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {MetaNodeStake} from "../../contracts/MetaNodeStake.sol";

/// @notice 仅用于测试 UUPS 升级流程的 V2 实现：只新增函数，不改存储布局
/// @custom:oz-upgrades-from MetaNodeStake
contract MetaNodeStakeV2 is MetaNodeStake {
    function version() external pure returns (string memory) {
        return "v2";
    }
}
