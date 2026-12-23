# MetaNodeStake：Hardhat 2 → Foundry 迁移记录

- 日期：2026-11-17
- 范围：`stake-contract/`。迁移本身未改动合约；第 3 节的合约问题于 2026-11-19 与 2026-12-16 分两批修复。
- 结果：编译 ✅ / 测试 44 项全部通过 ✅ / 本地 Anvil 部署及端到端业务流程 ✅ / Sepolia 部署与升级脚本均已就绪（[deployments/11155111.json](stake-contract/deployments/11155111.json)）

## 1. 迁移概览

| 项目 | 迁移前 | 迁移后 |
| --- | --- | --- |
| 框架 | Hardhat 2.22 + hardhat-toolbox + ignition | Foundry（forge 1.8.1） |
| 编译器 | solc 0.8.22，optimizer 关闭 | 保持不变；显式锁定 `evm_version = "shanghai"` |
| OZ 合约 | npm `@openzeppelin/contracts(-upgradeable)` 5.3.0 | `lib/` 中锁定 **v5.3.0**，与链上已部署版本保持一致 |
| 可升级部署 | `@openzeppelin/hardhat-upgrades` 3.9.1 | `openzeppelin-foundry-upgrades` v0.4.4 + `@openzeppelin/upgrades-core` 1.48.0 |
| 测试 | 1 个 JS 文件，14 个顺序依赖的用例 | `test/MetaNodeStake.t.sol`：40 个单元/模糊/回归测试 + 1 个 Legacy 升级测试 + 3 个 OZ 升级安全校验（共 44 项） |
| 部署脚本 | 7 个 JS 脚本 + ignition 模块 | `script/Deploy.s.sol`、`script/AddPool.s.sol`、`script/Upgrade.s.sol`；其余运维脚本改用 `cast` 命令（对照表见 README） |
| 密钥 | `hardhat.config.js` 硬编码 Infura / Etherscan key，私钥放在 `.env` | 全部改为环境变量；私钥推荐用 `cast wallet import` 生成的加密 keystore |
| 覆盖率 / gas | solidity-coverage / hardhat-gas-reporter | `forge coverage` / `forge test --gas-report` |

`MetaNodeStake.sol` 当前覆盖率：行 89%、函数 87.5%、分支 55%。

## 2. 遇到的问题及解决方案

### 问题 1：项目不是 git 仓库，`forge install` 默认依赖 git submodule
- **现象**：`forge install` 会尝试把依赖注册为 submodule。
- **解决**：使用 `forge install --no-git`，并用 `@tag` 锁定版本。代价是没有 `foundry.lock`/submodule 记录版本，因此版本写在 README 中。以后 `git init` 时建议改回 submodule 方式。

### 问题 2：OZ 依赖版本怎么选
- **背景**：Sepolia 上已有多个由 hardhat-upgrades 部署的 UUPS 代理（见 `.openzeppelin/sepolia.json`），原 lock 文件锁定的是 OZ 5.3.0。
- **解决**：Foundry 侧同样锁定 v5.3.0，不顺便升级到更新的 OZ 版本，避免编译产物和继承链发生变化，后续升级这些代理时也能直接做存储布局比对。

### 问题 3：Foundry 1.x 在 build 时默认跑 lint，输出大量 note/warning
- **现象**：`forge build` 输出 100+ 条 lint 信息，真正的编译结果被淹没。
- **解决**：在 `foundry.toml` 中设置 `[lint] lint_on_build = false`，需要时手动执行 `forge lint`。lint 里有几条是真问题，见第 3 节。

### 问题 4：`vm.prank` / `vm.expectRevert` 被提前"消耗"
Hardhat 里用 `.connect(signer)` 指定调用者，Foundry 里改用 `vm.prank`，但它只作用于**下一次外部调用**。迁移测试时踩了两种情况：
- **4a**：`vm.prank(admin); vm.expectRevert(...); stake.setEndBlock(stake.startBlock() - 1);`
  参数里的 `stake.startBlock()` 本身就是一次外部调用，它先吃掉了 prank 和 expectRevert，报错 `next call did not revert as expected`。
  → **先把参数算到局部变量里，再 prank。**
- **4b**：`vm.prank(admin); UnsafeUpgrades.upgradeProxy(proxy, newImpl, "")` 报 `AccessControlUnauthorizedAccount(<测试合约地址>)`。
  原因是库内部会先 `staticcall` 一次 `UPGRADE_INTERFACE_VERSION()`，这次读取消耗掉了 prank。
  → **改用 `vm.startPrank(admin) … vm.stopPrank()`**；参数里的 `new MetaNodeStakeV2()` 也要提前部署好。

### 问题 5：Windows 上升级校验调用到了 WSL 的 bash
- **现象**：校验报错路径为 `/home/macro/.npm/_npx/...`、`/mnt/c/Program Files/nodejs/node.exe: cannot execute binary file: Exec format error`。
- **原因**：`openzeppelin-foundry-upgrades` 通过 `bash -c "npx @openzeppelin/upgrades-core validate ..."` 执行校验。Windows 进程查找可执行文件时会优先命中 `C:\Windows\System32\bash.exe`（WSL），而不是 Git Bash。
- **解决**：在 `.env` 中设置 `OPENZEPPELIN_BASH_PATH="C:/Program Files/Git/bin/bash.exe"`。
- **后续补充（2026-11-19，Sepolia 部署时发现）**：最初配置的是 `Git/usr/bin/bash.exe`，在 Git Bash 终端里运行正常，但从 **PowerShell** 执行 `npm run deploy:sepolia` 时报错 `/bin/bash: C:/Program Files/nodejs/npx: No such file or directory`。
  - 原因：`usr/bin/bash.exe` 是 Git 内部的原始 bash，从 PowerShell 启动时 PATH 里没有 Git 的 `/usr/bin`。`npx` 脚本的 shebang `#!/usr/bin/env bash` 解析到 WSL 的 `system32\bash`，脚本无法执行。
  - 解决：改用 Git 的启动器 `Git/bin/bash.exe`，它会先配置 PATH 再启动 bash。已验证在 PowerShell 和 Git Bash 下都可用。

### 问题 6：`.env` 中带空格的值不加引号，整个文件被静默忽略
- **现象**：问题 5 的配置写进 `.env` 后时灵时不灵。用脚本打印 `vm.envOr("OPENZEPPELIN_BASH_PATH", "<unset>")`，结果是 `<unset>`。
- **原因**：`C:/Program Files/...` 中有空格，forge 的 dotenv 解析失败后**不报错**，直接跳过整个 `.env`。
- **解决**：值加双引号。`.env.example` 中已注明。

### 问题 7：npm 镜像源缺少 `@openzeppelin/upgrades-core@^1.48.0`
- **现象**：`npm error code ETARGET`。
- **原因**：全局 registry 是 `registry.npmmirror.com`，该镜像上 upgrades-core 只同步到 1.47.0，而 foundry-upgrades v0.4.4 要求 `^1.48.0`。
- **解决**：在项目级 `.npmrc` 中设置 `@openzeppelin:registry=https://registry.npmjs.org/`，只让这个 scope 走官方源，不影响全局镜像配置。

### 问题 8：npm 12 拒绝拉取 tarball（`EALLOWREMOTE`）
- **现象**：`Fetching packages of type "remote" have been disabled. Refusing to fetch "...registry.npmmirror.com/.../upgrades-core-1.48.0.tgz"`
- **原因**：npm 默认 `replace-registry-host=npmjs`，会把官方源返回的 tarball 地址改写成全局镜像地址；npm 12 又默认禁止拉取与所属 registry 不一致的"remote"包。
- **解决**：项目 `.npmrc` 再加一行 `replace-registry-host=never`。同时用最小的 `package.json` 把 upgrades-core 装到本地 `node_modules`，npx 直接使用本地版本，不必每次临时下载。

### 问题 9：`Found multiple contracts with name contracts/MetaNodeStake.sol:MetaNodeStake`
- **原因**：forge 是增量编译，改过代码后 `out/build-info/` 中会残留旧的 build-info，upgrades-core 扫描时会看到两份同名合约。这是 OZ 官方文档写明的限制。
- **解决**：凡是会触发升级校验的命令（含 `Upgrades.*` 的测试、部署脚本），都加上 `--force`，或先执行 `forge clean`。npm scripts 中已经内置。单元测试使用 `UnsafeUpgrades`（不调用 npx），不受影响，也更快。

### 问题 10：Hardhat 测试写法与 Foundry 的差异
| Hardhat | Foundry | 说明 |
| --- | --- | --- |
| `for (...) provider.send("evm_mine")` | `vm.roll(block.number + n)` | 一行跳过任意区块 |
| ETH 余额断言 `lt(2e18).gt(1.9e18)`（要扣 gas） | `assertEq(delta, 2 ether)` | Foundry 测试默认 gasPrice = 0，可以精确断言 |
| 14 个 `it` 共享状态、按顺序执行 | 每个测试在 `setUp()` 后独立运行 | 用例互不依赖，可单独执行（`--match-test`） |
| `upgrades.deployProxy` | `UnsafeUpgrades.deployUUPSProxy`（单测）/ `Upgrades.deployUUPSProxy`（脚本，带校验） | |

### 问题 11：配置文件中硬编码密钥 ⚠️
- 旧 `hardhat.config.js` 中明文写着 Infura 项目 ID 和 Etherscan API Key，项目原始仓库是公开的。
- **解决**：新配置全部改为读取 `${SEPOLIA_RPC_URL}`、`${ETHERSCAN_API_KEY}`。**建议到 Infura / Etherscan 后台轮换这两个 key。** 部署私钥建议用 `cast wallet import deployer --interactive` 生成加密 keystore，命令行传 `--account deployer`。

### 问题 12：旧 README 中 ignition 模块文件名的问题
- 旧 README 提到 ignition 生成的模块文件总是叫 `Rcc.js`，需要手动重命名。迁移后不再使用 ignition，统一用 `script/Deploy.s.sol`，该问题不再存在。

## 3. 迁移中及后续审阅发现的合约问题（2026-11-19 & 2026-12-16 已全部修复）

以下问题由 `forge lint`、PRD 代码审阅和编写测试时发现，分两批修复并全部补充了回归测试：

| # | 问题 | 修复 | 回归测试 |
| --- | --- | --- | --- |
| 1 | `_safeMetaNodeTransfer` 用 `MetaNode.transfer` 且不检查返回值 | 删除该函数，`claim` 中改用 `SafeERC20.safeTransfer` | `test_ClaimSingleUser` 等 |
| 1+ | **（修 #1 时发现的关联 bug）** 奖励余额不足时只转出余额，但 `pendingMetaNode` 已被清零，差额永久丢失 | 只发放实际余额 `paid`，差额 `pending - paid` 留在 `pendingMetaNode` 中，补充余额后可继续领取；`Claim` 事件记录实际发放的数量 | `test_ClaimWithInsufficientRewardBalanceKeepsRemainder`、`test_ClaimEmitsActualPaidAmount` |
| 2 | `deposit` 用 `>`、`depositETH` 用 `>=`，最小质押量校验不一致 | `deposit` 统一为 `>=` | `test_DepositErc20ExactMinimum`、`test_RevertWhen_DepositErc20BelowMinimum` |
| 3 | 继承了 `PausableUpgradeable`，但没有对外提供 `pause()/unpause()`，全局暂停不可用 | 新增 `pause()` / `unpause()`（仅 `ADMIN_ROLE`）；`initialize` 中补 `__Pausable_init()` | `test_PauseBlocksUserActions`、`test_RevertWhen_NonAdminPauses` |
| 4 | 实现合约没有 `_disableInitializers()`，任何人都能初始化实现合约本身 | 加构造函数调用 `_disableInitializers()`，并标注 `@custom:oz-upgrades-unsafe-allow constructor` | `test_RevertWhen_InitializeImplementationDirectly` |
| 5 | 外部调用之后才更新状态或发事件。其中 `claim` 在转账**之后**才更新 `finishedMetaNode`，属于真实的 CEI 违规 | ① `deposit` 先记账再 `safeTransferFrom`；② `withdraw` 先发事件再转账；③ `claim` 先更新 `finishedMetaNode`/`pendingMetaNode` 和事件，最后转账；④ 继承 `ReentrancyGuardUpgradeable`，5 个用户函数加 `nonReentrant`（放在修饰器第一位） | `test_ReentrancyIsBlockedOnEthWithdraw` |
| 6 | **（2026-12-16）** 超过 `endBlock` 后池子第二次交互（及 `startBlock` 之前查询）会在 `getMultiplier` 中 revert，导致本金无法解押、奖励无法领取 | `getMultiplier` 截断后若 `_from >= _to` 直接返回 `0` | `test_AfterEndBlockPoolDoesNotLockUp`、`test_BeforeStartBlockOperationsWork` |
| 7 | **（2026-12-16）** `setMetaNodePerBlock` / `setEndBlock` 未先结算各池，历史未结算区块按新参数误算 | 修改前自动调用 `massUpdatePools()` | `test_SetMetaNodePerBlockUpdatesPoolsFirst` |
| 8 | **（2026-12-16）** `addPool` 允许重复添加同一种代币或权重为 0；3 参数 `updatePool` 允许锁定期为 0 | 补充 `duplicate staking token`、`invalid pool weight`、`invalid withdraw locked blocks` 校验（不新增状态变量，保持存储布局零变化） | `test_RevertWhen_AddDuplicatePool`、`test_RevertWhen_AddPoolWithZeroWeight`、`test_RevertWhen_UpdatePoolWithZeroLockBlocks` |
| 9 | **（2026-12-16）** 管理员调短锁定期后，`withdraw` 遇第一条未到期即 `break`，导致后发起但先到期的请求被阻塞，且与 `withdrawAmount` 不一致 | `withdraw` 改为单次遍历保序过滤全部 `unlockBlocks <= block.number` 的请求 | `test_WithdrawWhenLockPeriodShortenedUnlocksLaterRequestFirst` |
| 10 | **（2026-12-16）** 未加池时调用 `depositETH` 报数组越界 panic；文件头与 `finishedMetaNode` 注释误导 | `depositETH` 补 `checkPid(ETH_PID)`，修正源码注释 | `test_RevertWhen_DepositETHBeforePoolAdded` |

**升级兼容性**：Sepolia 上的现有代理可以直接升级到修复版。

- OZ 5.x 的 `ReentrancyGuardUpgradeable` 和 `PausableUpgradeable` 使用 ERC-7201 命名空间存储，不占用原有存储槽。存储变量和结构体都没有改动。
- 旧代理升级后不会执行 `__ReentrancyGuard_init`，状态槽保持 0。OZ 5 的检查条件是 `== ENTERED(2)`，因此 0 也能正常工作，测试中已经验证。
- 原版源码从 `hardhat-legacy/ignition/.../build-info` 中取出，保存为 `test/mocks/legacy/MetaNodeStakeLegacy.sol`（只改了合约名），用来：
  - `test_FixedVersionIsUpgradeSafeFromLegacy`：用 upgrades-core 比对存储布局
  - `test_UpgradeFromLegacyKeepsStateAndEnablesFixes`：用原版部署代理并产生用户数据，升级后验证质押余额、待领奖励、角色都完整保留，且 claim/unstake/withdraw/pause 都能正常使用

**ABI 变化**：只有新增，没有删改，包括 `pause()`、`unpause()`、`paused()`、`Paused`/`Unpaused` 事件和几个新的 custom error。前端现有调用不受影响。如需使用暂停功能，执行 `npm run abi` 重新导出 ABI。

**修复后剩余的 lint 提示**：`reentrancy-events` 仍有 16 条，均为误报，连 `setMetaNode`、`pauseWithdraw` 这类没有外部调用的函数、以及已经把 emit 挪到转账之前的 `withdraw` 都被标记。其余是风格类提示（`require-revert-in-loop`、`divide-before-multiply` 等），不影响安全。

## 4. 验证记录

```
forge build                      → Compiler run successful
forge test --force               → 44 passed; 0 failed（含 3 项 upgrades-core 校验 + 1 项 Legacy 无损升级测试）
forge coverage                   → MetaNodeStake.sol 行覆盖 89%+
npm run deploy:anvil             → MetaNodeToken / Proxy / Impl 部署成功，1e25 MetaNode 已转入质押合约
AddPool.s.sol ×2                 → pid 0 = ETH 池，pid 1 = 自动部署的 TestERC20 池
cast：depositETH 10 ETH → 出 10 个块 → pendingMetaNode = 5e18（两个池权重各 500，各分一半） → claim → unstake 2 ETH → 出 20 个块 → withdraw 到账约 2 ETH（扣除 gas）
```
