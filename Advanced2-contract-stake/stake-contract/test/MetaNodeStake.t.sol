// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {Upgrades, UnsafeUpgrades, Options} from "@openzeppelin/foundry-upgrades/Upgrades.sol";
import {Initializable} from "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import {PausableUpgradeable} from "@openzeppelin/contracts-upgradeable/utils/PausableUpgradeable.sol";
import {ReentrancyGuardUpgradeable} from "@openzeppelin/contracts-upgradeable/utils/ReentrancyGuardUpgradeable.sol";

import {MetaNodeStake} from "../contracts/MetaNodeStake.sol";
import {MetaNodeToken} from "../contracts/MetaNode.sol";
import {TestERC20} from "../contracts/TestERC20.sol";
import {MetaNodeStakeV2} from "./mocks/MetaNodeStakeV2.sol";
import {MetaNodeStakeLegacy} from "./mocks/legacy/MetaNodeStakeLegacy.sol";

/// @notice 在收到 ETH 时尝试重入 claim，用来验证 nonReentrant
contract ReentrantStaker {
    MetaNodeStake internal immutable stake;
    bytes4 public reentryError;
    bool public reentryAttempted;

    constructor(MetaNodeStake _stake) {
        stake = _stake;
    }

    function stakeAndUnstake() external payable {
        stake.depositETH{value: msg.value}();
        stake.unstake(0, msg.value);
    }

    function withdraw() external {
        stake.withdraw(0);
    }

    receive() external payable {
        reentryAttempted = true;
        try stake.claim(0) {}
        catch (bytes memory reason) {
            reentryError = bytes4(reason);
        }
    }
}

/// @notice 拒收 ETH，用来覆盖 _safeETHTransfer 的 call 失败分支
contract RejectingEthReceiver {
    MetaNodeStake internal immutable stake;

    constructor(MetaNodeStake _stake) {
        stake = _stake;
    }

    function stakeAndUnstake() external payable {
        stake.depositETH{value: msg.value}();
        stake.unstake(0, msg.value);
    }

    function withdraw() external {
        stake.withdraw(0);
    }

    receive() external payable {
        revert("reject eth");
    }
}

/// @notice 收到 ETH 时返回 ABI 编码的 bool，用来覆盖 _safeETHTransfer 的 data.length > 0 分支
contract ReturningEthReceiver {
    MetaNodeStake internal immutable stake;
    bool public shouldReturnTrue = true;

    constructor(MetaNodeStake _stake) {
        stake = _stake;
    }

    function setReturnValue(bool v) external {
        shouldReturnTrue = v;
    }

    function stakeAndUnstake() external payable {
        stake.depositETH{value: msg.value}();
        stake.unstake(0, msg.value);
    }

    function withdraw() external {
        stake.withdraw(0);
    }

    receive() external payable {
        bool ret = shouldReturnTrue;
        assembly {
            mstore(0x00, ret)
            return(0x00, 0x20)
        }
    }
}

/// @notice 由 hardhat-legacy/test/01_MetaNodeStakeTest.js 迁移而来，并补充了奖励、权限、升级等用例。
/// 单元测试使用 UnsafeUpgrades（跳过 npx 校验，速度快）；升级安全校验见 MetaNodeStakeUpgradeSafetyTest。
contract MetaNodeStakeTest is Test {
    uint256 internal constant META_NODE_PER_BLOCK = 100;
    uint256 internal constant BLOCK_RANGE = 10_000;
    uint256 internal constant UNSTAKE_LOCKED_BLOCKS = 10;
    uint256 internal constant ETH_PID = 0;
    uint256 internal constant ERC20_PID = 1;

    address internal admin = makeAddr("admin");
    address internal user1 = makeAddr("user1");
    address internal user2 = makeAddr("user2");
    address internal user3 = makeAddr("user3");

    MetaNodeToken internal metaNode;
    TestERC20 internal stToken;
    MetaNodeStake internal stake;

    function setUp() public {
        vm.startPrank(admin);
        metaNode = new MetaNodeToken();
        stToken = new TestERC20("Test Stake Token", "TST", 1_000_000 ether);

        address proxy = UnsafeUpgrades.deployUUPSProxy(
            address(new MetaNodeStake()),
            abi.encodeCall(
                MetaNodeStake.initialize,
                (IERC20(address(metaNode)), block.number, block.number + BLOCK_RANGE, META_NODE_PER_BLOCK)
            )
        );
        stake = MetaNodeStake(proxy);

        // 第一个池子必须是 ETH 池
        stake.addPool(address(0), 5, 1e15, UNSTAKE_LOCKED_BLOCKS, false);
        // 质押合约需要持有 MetaNode 才能发奖励
        metaNode.transfer(address(stake), 1_000_000 ether);
        vm.stopPrank();

        vm.deal(user1, 100 ether);
        vm.deal(user2, 100 ether);
    }

    // ---------------------------------------------------------------- helpers

    function _addErc20Pool() internal {
        vm.prank(admin);
        stake.addPool(address(stToken), 10, 1 ether, UNSTAKE_LOCKED_BLOCKS, false);
    }

    function _depositErc20(address who, uint256 amount) internal {
        vm.prank(admin);
        stToken.transfer(who, amount);
        vm.startPrank(who);
        stToken.approve(address(stake), amount);
        stake.deposit(ERC20_PID, amount);
        vm.stopPrank();
    }

    // ---------------------------------------------------------------- deploy / admin

    function test_Deploy() public view {
        assertEq(stake.poolLength(), 1);
        assertEq(address(stake.MetaNode()), address(metaNode));
        assertEq(stake.startBlock(), block.number);
        assertEq(stake.endBlock(), block.number + BLOCK_RANGE);
        assertEq(stake.MetaNodePerBlock(), META_NODE_PER_BLOCK);
        assertTrue(stake.hasRole(stake.DEFAULT_ADMIN_ROLE(), admin));
        assertTrue(stake.hasRole(stake.ADMIN_ROLE(), admin));
        assertTrue(stake.hasRole(stake.UPGRADE_ROLE(), admin));
    }

    function test_RevertWhen_InitializeTwice() public {
        vm.expectRevert();
        stake.initialize(IERC20(address(metaNode)), 0, 1, 1);
    }

    function test_SetMetaNode() public {
        MetaNodeToken newToken = new MetaNodeToken();
        vm.prank(admin);
        stake.setMetaNode(IERC20(address(newToken)));
        assertEq(address(stake.MetaNode()), address(newToken));
    }

    function test_PauseAndUnpauseWithdraw() public {
        vm.startPrank(admin);
        stake.pauseWithdraw();
        assertTrue(stake.withdrawPaused());

        vm.expectRevert("withdraw has been already paused");
        stake.pauseWithdraw();

        stake.unpauseWithdraw();
        assertFalse(stake.withdrawPaused());
        vm.stopPrank();
    }

    function test_PauseAndUnpauseClaim() public {
        vm.startPrank(admin);
        stake.pauseClaim();
        assertTrue(stake.claimPaused());

        vm.expectRevert("claim has been already paused");
        stake.pauseClaim();

        stake.unpauseClaim();
        assertFalse(stake.claimPaused());
        vm.stopPrank();
    }

    function test_SetStartBlock() public {
        vm.prank(admin);
        stake.setStartBlock(block.number);
        assertEq(stake.startBlock(), block.number);
    }

    function test_SetEndBlock() public {
        uint256 endBlock = stake.startBlock() + 100;
        vm.prank(admin);
        stake.setEndBlock(endBlock);
        assertEq(stake.endBlock(), endBlock);

        // 注意：参数要先算好。若写成 setEndBlock(stake.startBlock() - 1)，
        // 参数里的 startBlock() 外部调用会先消耗掉 prank / expectRevert
        uint256 invalidEnd = stake.startBlock() - 1;
        vm.prank(admin);
        vm.expectRevert("start block must be smaller than end block");
        stake.setEndBlock(invalidEnd);
    }

    function test_RevertWhen_NonAdminCallsAdminFunction() public {
        bytes32 role = stake.ADMIN_ROLE();
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, user1, role));
        vm.prank(user1);
        stake.pauseWithdraw();
    }

    // ---------------------------------------------------------------- pools

    function test_AddPool() public {
        _addErc20Pool();
        assertEq(stake.poolLength(), 2);
        assertEq(stake.totalPoolWeight(), 15);

        (address stTokenAddress, uint256 poolWeight,,,, uint256 minDepositAmount, uint256 lockedBlocks) =
            stake.pool(ERC20_PID);
        assertEq(stTokenAddress, address(stToken));
        assertEq(poolWeight, 10);
        assertEq(minDepositAmount, 1 ether);
        assertEq(lockedBlocks, UNSTAKE_LOCKED_BLOCKS);
    }

    function test_RevertWhen_AddPoolWithZeroAddressAfterEthPool() public {
        vm.prank(admin);
        vm.expectRevert("invalid staking token address");
        stake.addPool(address(0), 1, 0, 1, false);
    }

    function test_UpdatePoolInfoAndWeight() public {
        vm.startPrank(admin);
        stake.updatePool(ETH_PID, 1e15, 10);
        stake.setPoolWeight(ETH_PID, 20, true);
        vm.stopPrank();

        (, uint256 poolWeight,,,,,) = stake.pool(ETH_PID);
        assertEq(poolWeight, 20);
        assertEq(stake.totalPoolWeight(), 20);
    }

    function test_GetMultiplier() public view {
        uint256 fromBlock = stake.startBlock();
        uint256 toBlock = fromBlock + 10;
        assertEq(stake.getMultiplier(fromBlock, toBlock), META_NODE_PER_BLOCK * 10);
    }

    // ---------------------------------------------------------------- deposit / unstake / withdraw

    function test_Deposit() public {
        _addErc20Pool();

        vm.prank(user1);
        stake.depositETH{value: 10 ether}();
        vm.prank(user2);
        stake.depositETH{value: 20 ether}();
        _depositErc20(user3, 200 ether);

        assertEq(stake.stakingBalance(ETH_PID, user1), 10 ether);
        assertEq(stake.stakingBalance(ETH_PID, user2), 20 ether);
        assertEq(stake.stakingBalance(ERC20_PID, user3), 200 ether);
        assertEq(address(stake).balance, 30 ether);
        assertEq(stToken.balanceOf(address(stake)), 200 ether);
    }

    function test_RevertWhen_DepositEthBelowMinimum() public {
        vm.prank(user1);
        vm.expectRevert("deposit amount is too small");
        stake.depositETH{value: 1e14}();
    }

    function testFuzz_DepositETH(uint96 amount) public {
        vm.assume(amount >= 1e15);
        vm.deal(user1, amount);
        vm.prank(user1);
        stake.depositETH{value: amount}();
        assertEq(stake.stakingBalance(ETH_PID, user1), amount);
    }

    function test_Unstake() public {
        _addErc20Pool();
        vm.prank(user1);
        stake.depositETH{value: 10 ether}();
        _depositErc20(user3, 200 ether);

        vm.prank(user1);
        stake.unstake(ETH_PID, 2 ether);
        vm.prank(user3);
        stake.unstake(ERC20_PID, 10 ether);

        assertEq(stake.stakingBalance(ETH_PID, user1), 8 ether);
        assertEq(stake.stakingBalance(ERC20_PID, user3), 190 ether);

        (uint256 requestAmount, uint256 pendingWithdrawAmount) = stake.withdrawAmount(ETH_PID, user1);
        assertEq(requestAmount, 2 ether);
        assertEq(pendingWithdrawAmount, 0); // 仍在锁定期
    }

    function test_RevertWhen_UnstakeWhileWithdrawPaused() public {
        vm.prank(user1);
        stake.depositETH{value: 1 ether}();
        vm.prank(admin);
        stake.pauseWithdraw();

        vm.prank(user1);
        vm.expectRevert("withdraw is paused");
        stake.unstake(ETH_PID, 1 ether);
    }

    function test_Withdraw() public {
        _addErc20Pool();
        vm.prank(user1);
        stake.depositETH{value: 10 ether}();
        _depositErc20(user3, 200 ether);

        vm.prank(user1);
        stake.unstake(ETH_PID, 2 ether);
        vm.prank(user3);
        stake.unstake(ERC20_PID, 10 ether);

        // 锁定期内 withdraw 不转出任何资产
        uint256 ethBefore = user1.balance;
        vm.prank(user1);
        stake.withdraw(ETH_PID);
        assertEq(user1.balance, ethBefore);

        // 跳过锁定区块（Hardhat 中是循环 evm_mine，这里一行 vm.roll）
        vm.roll(block.number + UNSTAKE_LOCKED_BLOCKS);

        uint256 tokenBefore = stToken.balanceOf(user3);
        vm.prank(user1);
        stake.withdraw(ETH_PID);
        vm.prank(user3);
        stake.withdraw(ERC20_PID);

        // Foundry 测试默认 gasPrice = 0，ETH 余额可以精确断言
        assertEq(user1.balance - ethBefore, 2 ether);
        assertEq(stToken.balanceOf(user3) - tokenBefore, 10 ether);

        (uint256 requestAmount,) = stake.withdrawAmount(ETH_PID, user1);
        assertEq(requestAmount, 0);
    }

    // ---------------------------------------------------------------- rewards

    function test_ClaimSingleUser() public {
        vm.prank(user1);
        stake.depositETH{value: 10 ether}();

        vm.roll(block.number + 10);
        assertEq(stake.pendingMetaNode(ETH_PID, user1), 10 * META_NODE_PER_BLOCK);

        vm.prank(user1);
        stake.claim(ETH_PID);
        assertEq(metaNode.balanceOf(user1), 10 * META_NODE_PER_BLOCK);
        assertEq(stake.pendingMetaNode(ETH_PID, user1), 0);
    }

    function test_ClaimProportionalToStake() public {
        vm.prank(user1);
        stake.depositETH{value: 10 ether}();
        vm.prank(user2);
        stake.depositETH{value: 20 ether}();

        vm.roll(block.number + 30);

        vm.prank(user1);
        stake.claim(ETH_PID);
        vm.prank(user2);
        stake.claim(ETH_PID);

        assertEq(metaNode.balanceOf(user1), 1000);
        assertEq(metaNode.balanceOf(user2), 2000);
    }

    function test_UnstakeKeepsAccruedReward() public {
        vm.prank(user1);
        stake.depositETH{value: 10 ether}();
        vm.roll(block.number + 10);

        vm.prank(user1);
        stake.unstake(ETH_PID, 10 ether);
        vm.roll(block.number + 10); // 已全部解质押，不再产生新奖励

        vm.prank(user1);
        stake.claim(ETH_PID);
        assertEq(metaNode.balanceOf(user1), 10 * META_NODE_PER_BLOCK);
    }

    function test_RevertWhen_ClaimPaused() public {
        vm.prank(admin);
        stake.pauseClaim();
        vm.prank(user1);
        vm.expectRevert("claim is paused");
        stake.claim(ETH_PID);
    }

    // ---------------------------------------------------------------- 合约问题修复的回归测试

    /// 修复 4：实现合约构造函数调用 _disableInitializers，不能被直接初始化
    function test_RevertWhen_InitializeImplementationDirectly() public {
        address impl = UnsafeUpgrades.getImplementationAddress(address(stake));
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        MetaNodeStake(impl).initialize(IERC20(address(metaNode)), 0, 1, 1);
    }

    /// 修复 3：新增 pause/unpause，全局暂停生效
    function test_PauseBlocksUserActions() public {
        vm.prank(user1);
        stake.depositETH{value: 1 ether}();

        vm.prank(admin);
        stake.pause();
        assertTrue(stake.paused());

        vm.startPrank(user1);
        vm.expectRevert(PausableUpgradeable.EnforcedPause.selector);
        stake.depositETH{value: 1 ether}();
        vm.expectRevert(PausableUpgradeable.EnforcedPause.selector);
        stake.unstake(ETH_PID, 1 ether);
        vm.expectRevert(PausableUpgradeable.EnforcedPause.selector);
        stake.withdraw(ETH_PID);
        vm.expectRevert(PausableUpgradeable.EnforcedPause.selector);
        stake.claim(ETH_PID);
        vm.stopPrank();

        vm.prank(admin);
        stake.unpause();
        vm.prank(user1);
        stake.depositETH{value: 1 ether}();
        assertEq(stake.stakingBalance(ETH_PID, user1), 2 ether);
    }

    function test_RevertWhen_NonAdminPauses() public {
        bytes32 role = stake.ADMIN_ROLE();
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, user1, role));
        vm.prank(user1);
        stake.pause();
    }

    /// 修复 2：ERC20 池允许恰好等于最小质押量（与 depositETH 一致）
    function test_DepositErc20ExactMinimum() public {
        _addErc20Pool(); // minDepositAmount = 1 ether
        _depositErc20(user3, 1 ether);
        assertEq(stake.stakingBalance(ERC20_PID, user3), 1 ether);
    }

    function test_RevertWhen_DepositErc20BelowMinimum() public {
        _addErc20Pool();
        vm.prank(admin);
        stToken.transfer(user3, 1 ether);
        vm.startPrank(user3);
        stToken.approve(address(stake), 1 ether);
        vm.expectRevert("deposit amount is too small");
        stake.deposit(ERC20_PID, 1 ether - 1);
        vm.stopPrank();
    }

    /// 修复 1 附带：奖励余额不足时，未发放部分保留在 pending 中，补足余额后可继续领取
    function test_ClaimWithInsufficientRewardBalanceKeepsRemainder() public {
        // 部署一个奖励余额只有 300 的新质押合约
        vm.startPrank(admin);
        MetaNodeToken token = new MetaNodeToken();
        MetaNodeStake s = MetaNodeStake(
            UnsafeUpgrades.deployUUPSProxy(
                address(new MetaNodeStake()),
                abi.encodeCall(
                    MetaNodeStake.initialize,
                    (IERC20(address(token)), block.number, block.number + BLOCK_RANGE, META_NODE_PER_BLOCK)
                )
            )
        );
        s.addPool(address(0), 1, 0, UNSTAKE_LOCKED_BLOCKS, false);
        token.transfer(address(s), 300);
        vm.stopPrank();

        vm.prank(user1);
        s.depositETH{value: 1 ether}();
        vm.roll(block.number + 10); // 应得 1000

        vm.prank(user1);
        s.claim(ETH_PID);
        assertEq(token.balanceOf(user1), 300);
        assertEq(s.pendingMetaNode(ETH_PID, user1), 700); // 旧实现这里会是 0，差额丢失

        vm.prank(admin);
        token.transfer(address(s), 10_000);
        vm.prank(user1);
        s.claim(ETH_PID); // 同一区块，无新增奖励
        assertEq(token.balanceOf(user1), 1000);
        assertEq(s.pendingMetaNode(ETH_PID, user1), 0);
    }

    /// 修复 5：用户函数加了 nonReentrant，收款时重入会被拦截，主流程仍然成功
    function test_ReentrancyIsBlockedOnEthWithdraw() public {
        ReentrantStaker attacker = new ReentrantStaker(stake);
        attacker.stakeAndUnstake{value: 1 ether}();
        vm.roll(block.number + UNSTAKE_LOCKED_BLOCKS);

        attacker.withdraw();

        assertTrue(attacker.reentryAttempted());
        assertEq(attacker.reentryError(), ReentrancyGuardUpgradeable.ReentrancyGuardReentrantCall.selector);
        assertEq(address(attacker).balance, 1 ether);
    }

    /// 修复 5：Claim 事件记录的是实际发放的数量
    function test_ClaimEmitsActualPaidAmount() public {
        vm.prank(user1);
        stake.depositETH{value: 10 ether}();
        vm.roll(block.number + 10);

        vm.expectEmit(address(stake));
        emit MetaNodeStake.Claim(user1, ETH_PID, 10 * META_NODE_PER_BLOCK);
        vm.prank(user1);
        stake.claim(ETH_PID);
    }

    /// 修复 6（PRD 12.1）：超过 endBlock 后多次操作池子不会永久卡死，用户仍可查询、解押、领奖、提现
    function test_AfterEndBlockPoolDoesNotLockUp() public {
        uint256 end = stake.endBlock();
        vm.prank(user1);
        stake.depositETH{value: 10 ether}();

        // 超过 endBlock 后的第一次交互（会更新 lastRewardBlock > endBlock）
        vm.roll(end + 50);
        stake.updatePool(ETH_PID);
        assertEq(stake.pendingMetaNode(ETH_PID, user1), BLOCK_RANGE * META_NODE_PER_BLOCK);

        // 超过 endBlock 后的第二次及后续交互（旧实现会在 getMultiplier 中 revert）
        vm.roll(end + 100);
        assertEq(stake.getMultiplier(end + 50, end + 100), 0);
        assertEq(stake.pendingMetaNode(ETH_PID, user1), BLOCK_RANGE * META_NODE_PER_BLOCK);

        vm.startPrank(user1);
        stake.unstake(ETH_PID, 10 ether);
        stake.claim(ETH_PID);
        vm.stopPrank();

        assertEq(metaNode.balanceOf(user1), BLOCK_RANGE * META_NODE_PER_BLOCK);
        assertEq(stake.pendingMetaNode(ETH_PID, user1), 0);

        vm.roll(block.number + UNSTAKE_LOCKED_BLOCKS);
        uint256 ethBefore = user1.balance;
        vm.prank(user1);
        stake.withdraw(ETH_PID);
        assertEq(user1.balance - ethBefore, 10 ether);
    }

    /// 修复 6 关联边界：在 startBlock 之前质押和查询不会 revert，从 startBlock 才开始计息
    function test_BeforeStartBlockOperationsWork() public {
        vm.startPrank(admin);
        MetaNodeToken token = new MetaNodeToken();
        uint256 futureStart = block.number + 100;
        MetaNodeStake s = MetaNodeStake(
            UnsafeUpgrades.deployUUPSProxy(
                address(new MetaNodeStake()),
                abi.encodeCall(
                    MetaNodeStake.initialize,
                    (IERC20(address(token)), futureStart, futureStart + 500, META_NODE_PER_BLOCK)
                )
            )
        );
        s.addPool(address(0), 10, 1e15, UNSTAKE_LOCKED_BLOCKS, false);
        token.transfer(address(s), 1_000_000 ether);
        vm.stopPrank();

        vm.prank(user1);
        s.depositETH{value: 1 ether}();
        vm.roll(block.number + 50); // 仍在 startBlock 之前
        assertEq(s.getMultiplier(block.number - 10, block.number), 0);
        assertEq(s.pendingMetaNode(ETH_PID, user1), 0);

        vm.roll(futureStart + 10); // 越过 startBlock 10 个区块
        assertEq(s.pendingMetaNode(ETH_PID, user1), 10 * META_NODE_PER_BLOCK);
    }

    /// 修复 7：setMetaNodePerBlock 先结算各池，修改前后的区块分别按旧/新速率计算
    function test_SetMetaNodePerBlockUpdatesPoolsFirst() public {
        vm.prank(user1);
        stake.depositETH{value: 10 ether}();

        // 前 10 个区块按旧速率 100 产出 => 1000
        vm.roll(block.number + 10);
        vm.prank(admin);
        stake.setMetaNodePerBlock(300);

        // 后 10 个区块按新速率 300 产出 => 3000
        vm.roll(block.number + 10);
        assertEq(stake.pendingMetaNode(ETH_PID, user1), 10 * 100 + 10 * 300);
    }

    /// 修复 8：禁止重复添加相同质押代币，且禁止权重为 0
    function test_RevertWhen_AddDuplicatePool() public {
        _addErc20Pool();
        vm.prank(admin);
        vm.expectRevert("duplicate staking token");
        stake.addPool(address(stToken), 10, 1 ether, UNSTAKE_LOCKED_BLOCKS, true);
    }

    function test_RevertWhen_AddPoolWithZeroWeight() public {
        vm.prank(admin);
        vm.expectRevert("invalid pool weight");
        stake.addPool(address(stToken), 0, 1 ether, UNSTAKE_LOCKED_BLOCKS, false);
    }

    /// 修复 9：3 参数 updatePool 校验锁定期必须 > 0
    function test_RevertWhen_UpdatePoolWithZeroLockBlocks() public {
        vm.prank(admin);
        vm.expectRevert("invalid withdraw locked blocks");
        stake.updatePool(ETH_PID, 1e15, 0);
    }

    /// 修复 10：管理员缩短锁定期后，后发起但先到期的 unstake 请求可被 withdraw 取出，与 withdrawAmount 一致
    function test_WithdrawWhenLockPeriodShortenedUnlocksLaterRequestFirst() public {
        vm.prank(user1);
        stake.depositETH{value: 10 ether}();

        // 第 1 笔请求：锁定 100 块（unlock = start + 100）
        vm.prank(admin);
        stake.updatePool(ETH_PID, 1e15, 100);
        vm.prank(user1);
        stake.unstake(ETH_PID, 4 ether);

        // 管理员把锁定期缩短为 5 块
        vm.prank(admin);
        stake.updatePool(ETH_PID, 1e15, 5);

        // 第 2 笔请求：锁定 5 块（unlock = start + 5，比第 1 笔更早到期）
        vm.prank(user1);
        stake.unstake(ETH_PID, 3 ether);

        vm.roll(block.number + 10);

        (uint256 reqBefore, uint256 availBefore) = stake.withdrawAmount(ETH_PID, user1);
        assertEq(reqBefore, 7 ether);
        assertEq(availBefore, 3 ether);

        uint256 ethBefore = user1.balance;
        vm.prank(user1);
        stake.withdraw(ETH_PID);
        assertEq(user1.balance - ethBefore, 3 ether);

        // 第 1 笔仍在队列中
        (uint256 reqAfter, uint256 availAfter) = stake.withdrawAmount(ETH_PID, user1);
        assertEq(reqAfter, 4 ether);
        assertEq(availAfter, 0);

        // 等第 1 笔到期后可正常取出
        vm.roll(block.number + 100);
        vm.prank(user1);
        stake.withdraw(ETH_PID);
        assertEq(user1.balance - ethBefore, 7 ether);
    }

    /// 修复 11：未添加 ETH 池时调用 depositETH 报 invalid pid 而非数组越界 panic
    function test_RevertWhen_DepositETHBeforePoolAdded() public {
        vm.startPrank(admin);
        MetaNodeStake emptyStake = MetaNodeStake(
            UnsafeUpgrades.deployUUPSProxy(
                address(new MetaNodeStake()),
                abi.encodeCall(
                    MetaNodeStake.initialize,
                    (IERC20(address(metaNode)), block.number, block.number + BLOCK_RANGE, META_NODE_PER_BLOCK)
                )
            )
        );
        vm.stopPrank();

        vm.prank(user1);
        vm.expectRevert("invalid pid");
        emptyStake.depositETH{value: 1 ether}();
    }

    // ---------------------------------------------------------------- upgrade

    function test_UpgradeKeepsState() public {
        vm.prank(user1);
        stake.depositETH{value: 10 ether}();

        // 先部署新实现，再 prank；否则 prank 会被参数里的 `new` 消耗掉。
        // 且必须用 startPrank：upgradeProxy 内部会先 staticcall UPGRADE_INTERFACE_VERSION()，
        // 单次 vm.prank 会被这次读取消耗，真正的 upgradeToAndCall 就变成测试合约调用了
        address newImpl = address(new MetaNodeStakeV2());
        vm.startPrank(admin);
        UnsafeUpgrades.upgradeProxy(address(stake), newImpl, "");
        vm.stopPrank();

        assertEq(MetaNodeStakeV2(address(stake)).version(), "v2");
        assertEq(stake.stakingBalance(ETH_PID, user1), 10 ether);
        assertEq(stake.poolLength(), 1);
    }

    function test_RevertWhen_UpgradeByNonUpgrader() public {
        address newImpl = address(new MetaNodeStakeV2());
        bytes32 role = stake.UPGRADE_ROLE();
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, user1, role));
        vm.prank(user1);
        stake.upgradeToAndCall(newImpl, "");
    }

    // ---------------------------------------------------------------- 分支与边界覆盖率补充测试

    function test_RevertWhen_InitializeInvalidParameters() public {
        address impl = address(new MetaNodeStake());
        vm.expectRevert("invalid parameters");
        UnsafeUpgrades.deployUUPSProxy(
            impl,
            abi.encodeCall(MetaNodeStake.initialize, (IERC20(address(metaNode)), 100, 50, 1))
        );

        vm.expectRevert("invalid parameters");
        UnsafeUpgrades.deployUUPSProxy(
            impl,
            abi.encodeCall(MetaNodeStake.initialize, (IERC20(address(metaNode)), 10, 100, 0))
        );
    }

    function test_RevertWhen_UnpauseWithdrawOrClaimWhenNotPaused() public {
        vm.startPrank(admin);
        vm.expectRevert("withdraw has been already unpaused");
        stake.unpauseWithdraw();

        vm.expectRevert("claim has been already unpaused");
        stake.unpauseClaim();
        vm.stopPrank();
    }

    function test_RevertWhen_SetStartBlockAfterEndBlock() public {
        uint256 invalidStart = stake.endBlock() + 1;
        vm.prank(admin);
        vm.expectRevert("start block must be smaller than end block");
        stake.setStartBlock(invalidStart);
    }

    function test_RevertWhen_SetMetaNodePerBlockZero() public {
        vm.prank(admin);
        vm.expectRevert("invalid parameter");
        stake.setMetaNodePerBlock(0);
    }

    function test_RevertWhen_AddFirstPoolNonZeroAddress() public {
        vm.startPrank(admin);
        MetaNodeStake emptyStake = MetaNodeStake(
            UnsafeUpgrades.deployUUPSProxy(
                address(new MetaNodeStake()),
                abi.encodeCall(
                    MetaNodeStake.initialize,
                    (IERC20(address(metaNode)), block.number, block.number + BLOCK_RANGE, META_NODE_PER_BLOCK)
                )
            )
        );
        vm.expectRevert("invalid staking token address");
        emptyStake.addPool(address(stToken), 10, 1 ether, UNSTAKE_LOCKED_BLOCKS, false);
        vm.stopPrank();
    }

    function test_RevertWhen_AddPoolInvalidLockBlocksOrEnded() public {
        vm.prank(admin);
        vm.expectRevert("invalid withdraw locked blocks");
        stake.addPool(address(stToken), 10, 1 ether, 0, false);

        vm.roll(stake.endBlock());
        vm.prank(admin);
        vm.expectRevert("Already ended");
        stake.addPool(address(stToken), 10, 1 ether, UNSTAKE_LOCKED_BLOCKS, false);
    }

    function test_AddPoolWithUpdateAfterStartBlock() public {
        vm.prank(user1);
        stake.depositETH{value: 5 ether}();

        // 推进到 startBlock 之后，同时覆盖 _withUpdate = true 和 block.number > startBlock 分支
        vm.roll(block.number + 5);
        vm.prank(admin);
        stake.addPool(address(stToken), 10, 1 ether, UNSTAKE_LOCKED_BLOCKS, true);

        assertEq(stake.poolLength(), 2);
        (,, uint256 lastRewardBlock,,,,) = stake.pool(ERC20_PID);
        assertEq(lastRewardBlock, block.number);
    }

    function test_SetPoolWeightWithoutUpdateAndRevertOnZero() public {
        vm.startPrank(admin);
        stake.setPoolWeight(ETH_PID, 15, false);
        assertEq(stake.totalPoolWeight(), 15);

        vm.expectRevert("invalid pool weight");
        stake.setPoolWeight(ETH_PID, 0, false);
        vm.stopPrank();
    }

    function test_RevertWhen_InvalidPid() public {
        vm.expectRevert("invalid pid");
        stake.pendingMetaNode(99, user1);

        vm.expectRevert("invalid pid");
        stake.stakingBalance(99, user1);

        vm.expectRevert("invalid pid");
        stake.updatePool(99);
    }

    function test_PendingMetaNodeByBlockNumberDirect() public {
        vm.prank(user1);
        stake.depositETH{value: 10 ether}();

        // 当前区块应为 0
        assertEq(stake.pendingMetaNodeByBlockNumber(ETH_PID, user1, block.number), 0);
        // 预测未来 25 个区块的收益
        uint256 futureReward = stake.pendingMetaNodeByBlockNumber(ETH_PID, user1, block.number + 25);
        assertEq(futureReward, 25 * META_NODE_PER_BLOCK);
    }

    function test_MassUpdatePoolsDirect() public {
        _addErc20Pool();
        vm.prank(user1);
        stake.depositETH{value: 5 ether}();
        _depositErc20(user3, 10 ether);

        vm.roll(block.number + 10);
        stake.massUpdatePools();

        (,, uint256 ethLastBlock,,,,) = stake.pool(ETH_PID);
        (,, uint256 erc20LastBlock,,,,) = stake.pool(ERC20_PID);
        assertEq(ethLastBlock, block.number);
        assertEq(erc20LastBlock, block.number);
    }

    function test_RevertWhen_GetMultiplierInvalidBlockOrOverflow() public {
        vm.expectRevert("invalid block");
        stake.getMultiplier(100, 50);

        // 构造 multiplier 溢出
        vm.startPrank(admin);
        stake.setEndBlock(type(uint256).max);
        stake.setMetaNodePerBlock(type(uint256).max);
        vm.stopPrank();

        uint256 start = stake.startBlock();
        vm.expectRevert("multiplier overflow");
        stake.getMultiplier(start, start + 2);
    }

    function test_RevertWhen_UpdatePoolOverflow() public {
        // 1. multiplier * poolWeight 溢出
        vm.startPrank(admin);
        stake.setMetaNodePerBlock(type(uint256).max / 2);
        vm.stopPrank();
        vm.roll(block.number + 1);
        vm.expectRevert("overflow");
        stake.updatePool(ETH_PID);

        // 2. totalMetaNode * 1 ether 溢出（poolWeight = 5, totalPoolWeight = 5 => totalMetaNode = MetaNodePerBlock）
        vm.startPrank(admin);
        stake.setPoolWeight(ETH_PID, 1, false);
        stake.setMetaNodePerBlock(type(uint256).max / 1e10);
        vm.stopPrank();
        vm.prank(user1);
        stake.depositETH{value: 1 ether}();
        vm.roll(block.number + 1);
        vm.expectRevert("overflow");
        stake.updatePool(ETH_PID);
    }

    function test_RevertWhen_UpdatePoolAccMetaNodePerSTOverflow() public {
        // 构造 accMetaNodePerST 累加溢出：先让 accMetaNodePerST 接近 uint256.max，再滚一个块累加溢出
        vm.startPrank(admin);
        stake.updatePool(ETH_PID, 0, UNSTAKE_LOCKED_BLOCKS);
        stake.setPoolWeight(ETH_PID, 1, false);
        stake.setMetaNodePerBlock(type(uint256).max / (2 ether) + 1);
        vm.stopPrank();

        vm.prank(user1);
        stake.depositETH{value: 1}(); // 1 wei 质押，使 totalMetaNode * 1e18 / 1 刚好超过 uint256.max / 2

        vm.roll(block.number + 1);
        stake.updatePool(ETH_PID); // 第一次更新成功，accMetaNodePerST > uint256.max / 2

        vm.roll(block.number + 1);
        vm.expectRevert("overflow");
        stake.updatePool(ETH_PID); // 第二次累加溢出
    }

    function test_RevertWhen_DepositEthViaErc20Deposit() public {
        vm.prank(user1);
        vm.expectRevert("deposit not support ETH staking");
        stake.deposit(ETH_PID, 1 ether);
    }

    function test_DepositAndUnstakeZeroWhenMinDepositIsZero() public {
        _addErc20Pool();
        vm.prank(admin);
        stake.updatePool(ERC20_PID, 0, UNSTAKE_LOCKED_BLOCKS);

        vm.startPrank(user3);
        stake.deposit(ERC20_PID, 0);
        stake.unstake(ERC20_PID, 0);
        vm.stopPrank();

        assertEq(stake.stakingBalance(ERC20_PID, user3), 0);
    }

    function test_RevertWhen_UnstakeExceedsBalance() public {
        vm.prank(user1);
        stake.depositETH{value: 1 ether}();

        vm.prank(user1);
        vm.expectRevert("Not enough staking token balance");
        stake.unstake(ETH_PID, 2 ether);
    }

    function test_AdditionalDepositAccumulatesPendingReward() public {
        vm.prank(user1);
        stake.depositETH{value: 2 ether}();

        // 经过 10 个区块产生 1000 奖励后再次追加质押（覆盖 _deposit 中 pendingMetaNode_ > 0 分支）
        vm.roll(block.number + 10);
        vm.prank(user1);
        stake.depositETH{value: 3 ether}();

        assertEq(stake.stakingBalance(ETH_PID, user1), 5 ether);
        assertEq(stake.pendingMetaNode(ETH_PID, user1), 10 * META_NODE_PER_BLOCK);

        // 再过 10 个区块后一次性领取总奖励 2000
        vm.roll(block.number + 10);
        vm.prank(user1);
        stake.claim(ETH_PID);
        assertEq(metaNode.balanceOf(user1), 20 * META_NODE_PER_BLOCK);
    }

    function test_WithdrawPartialUnlockedCompactsQueue() public {
        vm.prank(user1);
        stake.depositETH{value: 10 ether}();

        // 第 1 笔解押：t0 发起，t0 + 10 解锁
        vm.prank(user1);
        stake.unstake(ETH_PID, 3 ether);

        // 过 5 个块后发起第 2 笔解押：t0 + 5 发起，t0 + 15 解锁
        vm.roll(block.number + 5);
        vm.prank(user1);
        stake.unstake(ETH_PID, 4 ether);

        // 再过 5 个块（t0 + 10）：第 1 笔到期、第 2 笔仍在锁定 -> 触发队列前移压缩 writeIdx != i
        vm.roll(block.number + 5);
        uint256 ethBefore = user1.balance;
        vm.prank(user1);
        stake.withdraw(ETH_PID);
        assertEq(user1.balance - ethBefore, 3 ether);

        (uint256 reqAfter, uint256 availAfter) = stake.withdrawAmount(ETH_PID, user1);
        assertEq(reqAfter, 4 ether);
        assertEq(availAfter, 0);

        // 再过 5 个块（t0 + 15）：取出剩下的第 2 笔
        vm.roll(block.number + 5);
        vm.prank(user1);
        stake.withdraw(ETH_PID);
        assertEq(user1.balance - ethBefore, 7 ether);
    }

    function test_ClaimWhenPendingIsZero() public {
        uint256 balBefore = metaNode.balanceOf(user1);
        vm.prank(user1);
        stake.claim(ETH_PID);
        assertEq(metaNode.balanceOf(user1), balBefore);
    }

    function test_SafeETHTransferBranches() public {
        // 1. 收款方 revert -> ETH transfer call failed
        RejectingEthReceiver rejecter = new RejectingEthReceiver(stake);
        rejecter.stakeAndUnstake{value: 1 ether}();
        vm.roll(block.number + UNSTAKE_LOCKED_BLOCKS);
        vm.expectRevert("ETH transfer call failed");
        rejecter.withdraw();

        // 2. 收款方返回 abi.encode(false) -> ETH transfer operation did not succeed
        ReturningEthReceiver receiver = new ReturningEthReceiver(stake);
        receiver.setReturnValue(false);
        receiver.stakeAndUnstake{value: 1 ether}();
        vm.roll(block.number + UNSTAKE_LOCKED_BLOCKS);
        vm.expectRevert("ETH transfer operation did not succeed");
        receiver.withdraw();

        // 3. 收款方返回 abi.encode(true) -> 正常提现成功
        receiver.setReturnValue(true);
        receiver.withdraw();
        assertEq(address(receiver).balance, 1 ether);
    }
}

/// @notice 模拟 Sepolia 上已有代理的升级路径：用原始（修复前）实现部署代理并产生用户数据，
/// 再升级到修复后的 MetaNodeStake，验证数据保留且新功能可用。
contract MetaNodeStakeLegacyUpgradeTest is Test {
    address internal admin = makeAddr("admin");
    address internal user1 = makeAddr("user1");

    MetaNodeToken internal metaNode;
    address internal proxy;

    function setUp() public {
        vm.startPrank(admin);
        metaNode = new MetaNodeToken();
        proxy = UnsafeUpgrades.deployUUPSProxy(
            address(new MetaNodeStakeLegacy()),
            abi.encodeCall(MetaNodeStakeLegacy.initialize, (IERC20(address(metaNode)), block.number, 1_000_000, 100))
        );
        MetaNodeStakeLegacy(payable(proxy)).addPool(address(0), 1, 0, 10, false);
        metaNode.transfer(proxy, 1_000_000 ether);
        vm.stopPrank();

        vm.deal(user1, 10 ether);
        vm.prank(user1);
        MetaNodeStakeLegacy(payable(proxy)).depositETH{value: 5 ether}();
        vm.roll(block.number + 10);
    }

    function test_UpgradeFromLegacyKeepsStateAndEnablesFixes() public {
        uint256 pendingBefore = MetaNodeStakeLegacy(payable(proxy)).pendingMetaNode(0, user1);
        assertEq(pendingBefore, 1000);

        address newImpl = address(new MetaNodeStake());
        vm.startPrank(admin);
        UnsafeUpgrades.upgradeProxy(proxy, newImpl, "");
        vm.stopPrank();

        MetaNodeStake stake = MetaNodeStake(proxy);
        // 状态完整保留
        assertEq(stake.stakingBalance(0, user1), 5 ether);
        assertEq(stake.pendingMetaNode(0, user1), pendingBefore);
        assertTrue(stake.hasRole(stake.ADMIN_ROLE(), admin));
        assertFalse(stake.paused());

        // 升级后 nonReentrant 在未初始化的 ReentrancyGuard 存储上也能正常工作
        vm.startPrank(user1);
        stake.claim(0);
        stake.unstake(0, 5 ether);
        vm.roll(block.number + 10);
        stake.withdraw(0);
        vm.stopPrank();
        assertEq(metaNode.balanceOf(user1), pendingBefore);
        assertEq(user1.balance, 10 ether);

        // 新增的 pause 可用
        vm.prank(admin);
        stake.pause();
        assertTrue(stake.paused());
    }
}

/// @notice 调用 @openzeppelin/upgrades-core（经 ffi + npx）做升级安全校验，等价于 hardhat-upgrades 的 validate。
contract MetaNodeStakeUpgradeSafetyTest is Test {
    function test_ImplementationIsUpgradeSafe() public {
        Options memory opts;
        Upgrades.validateImplementation("MetaNodeStake.sol", opts);
    }

    /// 修复后的实现相对链上原始实现的存储布局兼容（Sepolia 现有代理可直接升级）
    function test_FixedVersionIsUpgradeSafeFromLegacy() public {
        Options memory opts;
        opts.referenceContract = "MetaNodeStakeLegacy.sol";
        Upgrades.validateUpgrade("MetaNodeStake.sol", opts);
    }

    function test_V2IsUpgradeSafeFromV1() public {
        Options memory opts;
        Upgrades.validateUpgrade("MetaNodeStakeV2.sol", opts);
    }
}
