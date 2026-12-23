# MetaNode Stake 产品需求文档（PRD · 基于现有实现反向梳理）

| 项目 | 内容 |
| --- | --- |
| 文档类型 | PRD（按已上线代码反推，描述"系统现在实际是怎么工作的"） |
| 依据代码 | `stake-contract/contracts/*.sol`、`stake-contract/script/*`、`stake-contract/test/*`、`stake-fe/src/*` |
| 目标读者 | 刚接手本项目的开发 / 产品 / 测试同学，包括没写过 Solidity 的新手 |
| 编写日期 | 2026-11-10（2026-12-16 同步更新至 Foundry 迁移、合约修复与前端多池版本） |

> **怎么读这份文档**
> - 只想了解业务：读第 1、3 章，再看第 4、5、6 章开头的"一句话"和"流程图"。
> - 要改合约 / 对接前端：第 4～9 章都要看，第 12 章的"已知问题"一定要看。
> - 文中的代码位置都指向 [MetaNodeStake.sol](stake-contract/contracts/MetaNodeStake.sol)。

---

## 目录

1. [项目概述](#1-项目概述)
2. [系统组成与核心合约职责](#2-系统组成与核心合约职责)
3. [业务全景：一个质押活动的完整生命周期](#3-业务全景一个质押活动的完整生命周期)
4. [质押（Stake）流程](#4-质押stake流程)
5. [提现（Withdraw）流程](#5-提现withdraw流程)
6. [奖励计算逻辑](#6-奖励计算逻辑)
7. [权限控制机制](#7-权限控制机制)
8. [数据存储结构](#8-数据存储结构)
9. [接口清单（函数 + 事件）](#9-接口清单函数--事件)
10. [前端交互说明](#10-前端交互说明)
11. [部署与运维流程](#11-部署与运维流程)
12. [问题修复记录与剩余设计边界](#12-问题修复记录与剩余设计边界)
13. [术语表](#13-术语表)

---

## 1. 项目概述

### 1.1 一句话说明

**MetaNode Stake 是一个"存币生息"的链上质押系统：用户把 ETH（或指定的 ERC20 代币）存进合约，存得越多、存得越久，就能按比例分到越多的 MetaNode 代币作为奖励。**

### 1.2 生活化类比

可以把它想象成一家"挖矿银行"：

| 现实世界 | MetaNode Stake |
| --- | --- |
| 银行里有好几个理财产品 | 合约里有多个**质押池（Pool）**，每个池只收一种币 |
| 每个产品分到的利息额度不同 | 每个池有一个**权重（poolWeight）**，权重越高分到的奖励越多 |
| 银行每天发一笔固定的利息总额 | 每出一个区块，合约就"产出"固定数量的 MetaNode（`MetaNodePerBlock`） |
| 你存的钱占产品总额的比例决定你拿多少利息 | 你质押的数量占池子总量的比例决定你分多少 MetaNode |
| 定期存款提前支取要等几天才到账 | 解除质押后要等一段**锁定期**（若干区块）才能把本金取走 |
| 利息可以随时单独领取 | 奖励可以随时调用 `claim` 领取，和本金互不影响 |
| 活动有开始和结束日期 | 只在 `startBlock` ～ `endBlock` 这段区块区间内产生奖励 |

### 1.3 参与角色

| 角色 | 是谁 | 能做什么 |
| --- | --- | --- |
| 普通用户（Staker） | 任何持有钱包的人 | 质押、解除质押、提取本金、领取奖励、查询数据 |
| 管理员（ADMIN_ROLE） | 部署者（默认） | 新建 / 调整质押池、调整奖励参数、暂停提现 / 领奖、更换奖励代币 |
| 升级者（UPGRADE_ROLE） | 部署者（默认） | 把合约逻辑升级到新版本 |
| 超级管理员（DEFAULT_ADMIN_ROLE） | 部署者（默认） | 给别人授予 / 撤销上面这些角色 |

### 1.4 核心功能一览

| 功能 | 用户侧函数 | 说明 |
| --- | --- | --- |
| 质押 ETH | `depositETH()` | 只能存入 0 号池（ETH 池） |
| 质押 ERC20 | `deposit(pid, amount)` | 存入 1 号及以后的池，需先 `approve` |
| 申请解除质押 | `unstake(pid, amount)` | 本金立刻停止计息，进入锁定期 |
| 提取本金 | `withdraw(pid)` | 把锁定期已结束的本金一次性取回 |
| 领取奖励 | `claim(pid)` | 把累计的 MetaNode 奖励转到自己钱包 |

---

## 2. 系统组成与核心合约职责

### 2.1 仓库结构

```
Advanced2-contract-stake/
├── stake-contract/              # 智能合约工程（Foundry）
│   ├── contracts/
│   │   ├── MetaNodeStake.sol    # ★ 核心：质押 + 奖励 + 权限 + 暂停 + 防重入 + 升级
│   │   ├── MetaNode.sol         # 奖励代币 MetaNodeToken（ERC20）
│   │   └── TestERC20.sol        # 测试用 ERC20，用来开 ERC20 质押池
│   ├── script/                  # Foundry 部署 / 加池 / 升级脚本（Deploy / AddPool / Upgrade）
│   ├── test/                    # Foundry 单元测试、模糊测试与 OZ 升级安全校验
│   ├── deployments/             # 按 chainId 记录的部署地址（如 11155111.json）
│   ├── broadcast/               # Foundry 广播交易记录
│   └── hardhat-legacy/          # 迁移前 Hardhat 2 历史归档
└── stake-fe/                    # 前端（Next.js 15 + wagmi + viem + RainbowKit）
    └── src/
        ├── context/PoolContext.tsx      # 全局多池状态与合约暂停状态管理
        ├── components/PoolSelector.tsx  # 多池切换栏与暂停告警横幅
        ├── hooks/useRewards.ts          # 实时 pendingMetaNode / stakingBalance 读取
        └── pages/                       # 首页质押 / 提现 / 领奖 三个页面（均支持多池）
```

### 2.2 核心合约与职责

| 合约 | 文件 | 类型 | 职责 |
| --- | --- | --- | --- |
| **MetaNodeStake** | [MetaNodeStake.sol](stake-contract/contracts/MetaNodeStake.sol) | 可升级合约（UUPS 代理模式） | **整个系统的大脑**。① 管理多个质押池；② 托管用户质押的 ETH / ERC20；③ 按区块计算并发放 MetaNode 奖励；④ 处理解除质押的锁定和提取；⑤ 角色权限与暂停开关；⑥ 合约升级授权 |
| **MetaNodeToken** | [MetaNode.sol](stake-contract/contracts/MetaNode.sol) | 普通 ERC20 | **奖励代币**。名称 `MetaNodeToken`，符号 `MetaNode`，18 位小数。部署时一次性给部署者铸造 1000 万枚，之后**没有增发功能**。部署者需要把代币转进 MetaNodeStake，合约才有奖励可发 |
| **TestERC20** | [TestERC20.sol](stake-contract/contracts/TestERC20.sol) | 普通 ERC20 | **测试用质押代币**。部署时给部署者铸造指定数量，用于演示"非 ETH 质押池"。生产环境可换成任意 ERC20 |
| ERC1967Proxy（OpenZeppelin） | 由 `Upgrades.deployUUPSProxy` 自动部署 | 代理合约 | **用户真正交互的地址**。它只保存数据，把所有调用转发给 MetaNodeStake 的实现合约执行。升级时只换实现合约，地址和数据都不变 |

> **新手须知：什么是"代理 + 实现"？**
> 区块链上的合约代码部署后不能改。为了能修 bug，项目用了"代理模式"：
> - **代理合约**：一个固定地址的"外壳"，存着所有数据（谁存了多少钱等）。
> - **实现合约**：真正的业务代码。
> - 用户永远调用代理地址；代理把请求"借用"实现合约的代码来执行。要升级时，只要让代理指向一份新的实现合约即可。
> - UUPS 是其中一种写法：**"能不能升级"的判断写在实现合约里**（见 `_authorizeUpgrade`，只有 `UPGRADE_ROLE` 能升级）。

### 2.3 MetaNodeStake 继承的基础模块

| 父合约（OpenZeppelin） | 提供的能力 | 本项目怎么用 |
| --- | --- | --- |
| `Initializable` | 用 `initialize()` 代替构造函数（代理模式下构造函数不生效） | 部署时调用一次 `initialize` 设置参数；构造函数调用 `_disableInitializers()` 锁死实现合约 |
| `UUPSUpgradeable` | 合约升级能力 | 只有 `UPGRADE_ROLE` 能升级 |
| `AccessControlUpgradeable` | 基于角色的权限控制 | 定义了 `ADMIN_ROLE`、`UPGRADE_ROLE` |
| `PausableUpgradeable` | 全局暂停开关 `whenNotPaused` | 暴露了 `pause()` / `unpause()`（`ADMIN_ROLE`），可一键冻结所有用户写操作 |
| `ReentrancyGuardUpgradeable` | 重入保护 `nonReentrant` | 5 个用户写函数均启用 `nonReentrant`（置于修饰器首位）并遵循 CEI 模式 |
| `SafeERC20`（库） | 安全地转 ERC20（兼容不规范代币） | 存取 ERC20 本金及 `claim` 发放 MetaNode 奖励时使用 |
| `Math`（库） | `tryMul/tryDiv/tryAdd` 等不会直接报错的运算 | 奖励计算中做溢出检查 |

### 2.4 合约之间的关系

```mermaid
flowchart LR
    U[用户钱包] -- depositETH / deposit / unstake / withdraw / claim --> P[ERC1967 代理<br/>固定地址 · 存所有数据]
    A[管理员] -- addPool / setPoolWeight / pause... --> P
    P -- delegatecall 借用代码 --> I[MetaNodeStake 实现合约<br/>业务逻辑]
    P -- transfer 发放奖励 --> M[MetaNodeToken<br/>奖励代币]
    P -- safeTransferFrom / safeTransfer --> E[ERC20 质押代币<br/>如 TestERC20]
    D[部署者] -- 预先转入 MetaNode 作为奖励库存 --> P
```

**关键点：MetaNodeStake 自己不会"印钞"。** 它发出去的每一个 MetaNode，都必须是事先有人转进合约里的。如果库存不够，用户本次只能领到合约现有余额，未发放的差额会保留在 `pendingMetaNode` 中，库存补足后可继续领取（见 6.7）。

---

## 3. 业务全景：一个质押活动的完整生命周期

```mermaid
flowchart TD
    S1[1. 部署 MetaNodeToken<br/>部署者拿到 1000 万 MetaNode] --> S2[2. 以代理方式部署 MetaNodeStake<br/>initialize: 奖励币地址 / startBlock / endBlock / 每区块奖励]
    S2 --> S3[3. 把 MetaNode 转入质押合约<br/>作为奖励库存]
    S3 --> S4[4. 管理员 addPool<br/>第 1 个池必须是 ETH 池 pid=0]
    S4 --> S5[5. 可选: addPool 增加 ERC20 池 pid=1,2...]
    S5 --> S6[6. 到达 startBlock 开始产生奖励]
    S6 --> S7[7. 用户 质押 → 持续计息 → 随时领奖]
    S7 --> S8[8. 用户 unstake → 等待锁定期 → withdraw 取回本金]
    S7 --> S9[9. 到达 endBlock 停止产生奖励<br/>已产生的奖励仍可领取]
```

### 3.1 时间轴上的几个关键点

```
区块高度 ──────────────────────────────────────────────────────────────────►
   │            │                                          │
 部署/加池    startBlock                                 endBlock
   │            │<──────────── 奖励产出区间 ───────────────>│
   │  在这之前质押：可以存，但奖励从 startBlock 才开始算       │  之后：不再产生新奖励，
   │                                                       │  也不能再 addPool
```

- **奖励只在 `[startBlock, endBlock)` 区间产生**（由 `getMultiplier` 截断实现）。
- **质押本身不受时间限制**：合约没有限制"必须在 startBlock 之后才能存"，也没有限制"endBlock 后不能存"。只是区间外存进来不产生奖励。
- 管理员可以随时用 `setStartBlock` / `setEndBlock` 调整区间（需保证 start ≤ end）。

---

## 4. 质押（Stake）流程

### 4.1 一句话

> 用户把币存进某个池子，合约先把这个池子"截至此刻"的奖励账算清，再把用户的存款记上，并给用户记一笔"起始线"，保证新存的钱不会分到以前的奖励。

### 4.2 两个入口

| 场景 | 函数 | 金额从哪来 | 最低金额校验 |
| --- | --- | --- | --- |
| 质押 ETH | `depositETH()`（payable） | 交易附带的 `msg.value` | `msg.value >= minDepositAmount`（**大于等于**） |
| 质押 ERC20 | `deposit(_pid, _amount)` | 合约从用户钱包 `safeTransferFrom` 划走（遵循 CEI：先 `_deposit` 记账再拉取代币） | `_amount >= minDepositAmount`（**大于等于**，已与 ETH 池统一） |

### 4.3 质押 ETH 的完整步骤

```mermaid
sequenceDiagram
    actor User as 用户
    participant Stake as MetaNodeStake
    User->>Stake: depositETH() 附带 1 ETH
    Stake->>Stake: 检查全局未暂停 (whenNotPaused)
    Stake->>Stake: 检查 0 号池是 ETH 池 (stTokenAddress == 0x0)
    Stake->>Stake: 检查 msg.value >= minDepositAmount
    Note over Stake: 进入内部函数 _deposit(0, 1 ETH)
    Stake->>Stake: ① updatePool(0)：把池子奖励账更新到当前区块
    Stake->>Stake: ② 若用户之前有存款，把"之前那部分存款到现在应得的奖励"<br/>记入 user.pendingMetaNode（暂存，不发放）
    Stake->>Stake: ③ user.stAmount += 1 ETH
    Stake->>Stake: ④ pool.stTokenAmount += 1 ETH
    Stake->>Stake: ⑤ 重设起始线 user.finishedMetaNode = stAmount × accMetaNodePerST
    Stake-->>User: 触发事件 Deposit(user, 0, 1 ETH)
```

### 4.4 质押 ERC20 的完整步骤

ERC20 不能像 ETH 那样"随交易附带"，所以需要**两笔交易**：

| 步骤 | 交易 | 谁调用 | 作用 |
| --- | --- | --- | --- |
| 第 1 笔 | `TestERC20.approve(质押合约地址, 数量)` | 用户 → 代币合约 | 授权质押合约可以从你钱包划走这么多币 |
| 第 2 笔 | `MetaNodeStake.deposit(pid, 数量)` | 用户 → 质押合约 | 合约执行 `safeTransferFrom` 把币划走，然后走与 ETH 相同的 `_deposit` 逻辑 |

`deposit` 额外的检查：
- `_pid != 0`：ETH 池不能用这个函数存（会报 `deposit not support ETH staking`）。
- `checkPid`：池子编号必须存在（否则 `invalid pid`）。

### 4.5 校验与报错一览

| 检查项 | 失败时的报错信息 | 适用函数 |
| --- | --- | --- |
| 全局暂停 | OpenZeppelin `EnforcedPause` | 两者 |
| 池子编号不存在 | `invalid pid` | 两者（`depositETH` 通过 `checkPid(0)` 校验） |
| 0 号池不是 ETH 池 | `invalid staking token address` | `depositETH` |
| 用 `deposit` 存 0 号池 | `deposit not support ETH staking` | `deposit` |
| 金额太小 | `deposit amount is too small` | 两者 |
| 未 approve / 余额不足 | ERC20 自身报错（如 `ERC20InsufficientAllowance`） | `deposit` |
| 计算溢出 | `user stAmount overflow` 等 | 两者 |

### 4.6 为什么"先结算、再记账"？

假设池子里已经产生了一大笔奖励，你此刻存入 100 ETH。如果合约不先结算，就会用你**新的** 100 ETH 去分**过去**产生的奖励，这对老用户不公平。
所以每次存款都严格按照：**① 更新池子 → ② 结算你旧存款的奖励 → ③ 增加存款 → ④ 重设起始线**。第 6 章会用数字例子把这件事讲透。

### 4.7 重要业务规则

- 质押后**立即开始计息**（从当前区块起，前提是在 `[startBlock, endBlock)` 内）。
- 追加质押时，旧存款产生的奖励**不会自动发给你**，而是存入 `pendingMetaNode`，需要你主动 `claim`。
- 质押没有上限，也没有"质押期限"，随时可以 `unstake`。

---

## 5. 提现（Withdraw）流程

### 5.1 一句话

> 取回本金分**两步**：先 `unstake` 申请（本金立即停止计息、进入锁定期），等锁定期过了再 `withdraw` 真正把钱转回钱包。

### 5.2 为什么要分两步？

这是 DeFi 质押中常见的设计（类似定期存款的"赎回到账期"）：
- 防止有人在快发奖励时冲进来、拿完马上跑（"闪电质押"薅羊毛）。
- 给项目方一个缓冲期，发生异常时可以暂停提现保护资金。

锁定期长度由每个池子的 `unstakeLockedBlocks` 决定。以以太坊约 12 秒一个区块计算，`unstakeLockedBlocks = 20` 大约是 4 分钟，`7200` 大约是 1 天。

### 5.3 第一步：`unstake(_pid, _amount)` 申请解除质押

```mermaid
sequenceDiagram
    actor User as 用户
    participant Stake as MetaNodeStake
    User->>Stake: unstake(0, 2 ETH)
    Stake->>Stake: 检查：全局未暂停 / pid 有效 / 提现未暂停
    Stake->>Stake: 检查 user.stAmount >= 2 ETH，否则报 "Not enough staking token balance"
    Stake->>Stake: ① updatePool(0) 更新池子奖励账
    Stake->>Stake: ② 把用户到此刻为止应得的奖励记入 user.pendingMetaNode
    Stake->>Stake: ③ user.stAmount -= 2 ETH（这部分从此不再计息）
    Stake->>Stake: ④ 往 user.requests 末尾追加一条记录：<br/>{amount: 2 ETH, unlockBlocks: 当前区块 + unstakeLockedBlocks}
    Stake->>Stake: ⑤ pool.stTokenAmount -= 2 ETH
    Stake->>Stake: ⑥ 重设起始线 finishedMetaNode
    Stake-->>User: 事件 RequestUnstake(user, 0, 2 ETH)
    Note over User,Stake: 此时钱还在合约里，用户钱包余额没变
```

### 5.4 第二步：`withdraw(_pid)` 提取已解锁的本金

```mermaid
sequenceDiagram
    actor User as 用户
    participant Stake as MetaNodeStake
    User->>Stake: withdraw(0)
    Stake->>Stake: 检查：全局未暂停 / pid 有效 / 提现未暂停
    loop 遍历全部申请（单次保序过滤）
        Stake->>Stake: 若 unlockBlocks <= 当前区块：累加金额（移出队列）
        Stake->>Stake: 若未解锁：保留并前移至紧凑位置
    end
    Stake->>Stake: pop 清理尾部多余槽位
    Stake-->>User: 事件 Withdraw(user, 0, 金额, 区块号)（CEI：先发事件再转账）
    alt ETH 池
        Stake->>User: 用 call 转 ETH
    else ERC20 池
        Stake->>User: safeTransfer 转 ERC20
    end
```

### 5.5 用时间线举例

假设 ETH 池 `unstakeLockedBlocks = 10`，用户已质押 10 ETH：

| 区块 | 用户操作 | stAmount | requests 队列 | 能 withdraw 多少 |
| --- | --- | --- | --- | --- |
| 100 | `unstake(0, 2 ETH)` | 8 | `[{2, 解锁于110}]` | 0 |
| 105 | `unstake(0, 3 ETH)` | 5 | `[{2, 110}, {3, 115}]` | 0 |
| 108 | `withdraw(0)` | 5 | 不变 | 0（交易成功但转 0，仍触发事件） |
| 112 | `withdraw(0)` | 5 | `[{3, 115}]` | **2 ETH** 到账 |
| 120 | `withdraw(0)` | 5 | `[]` | **3 ETH** 到账 |

### 5.6 查询待提取金额

前端可以调用只读函数 `withdrawAmount(pid, user)`，返回两个值：

| 返回值 | 含义 |
| --- | --- |
| `requestAmount` | 所有申请中（含未解锁）的总金额 |
| `pendingWithdrawAmount` | 其中**已经解锁、现在就能取**的金额 |

`requestAmount - pendingWithdrawAmount` 就是"还在锁定期的金额"。

### 5.7 重要业务规则

- `unstake` 后，被申请的那部分本金**立即停止产生奖励**（因为 `stAmount` 已经减掉了）。
- `unstake` 时**不会**自动把奖励发给你，只是把奖励结算到 `pendingMetaNode`，之后仍需 `claim`。
- `withdraw` 一次会取走**所有**已解锁的申请，不能只取其中一笔。
- `withdraw` 单次遍历全部申请，取出**所有**满足 `unlockBlocks <= block.number` 的申请并保序压缩未到期项；即使管理员中途把锁定期调短导致后发起的申请更早到期，也能立即取出，与只读函数 `withdrawAmount` 口径完全一致。
- `withdraw` 不需要（也没有）调用 `updatePool`，因为本金在 `unstake` 时已经不计息了。
- 管理员调用 `pauseWithdraw()` 后，`unstake` 和 `withdraw` **都**不能用。

---

## 6. 奖励计算逻辑

这是整个项目最难理解的部分，下面从直觉 → 公式 → 数字例子 → 边界情况逐层讲解。

### 6.1 直觉："每区块切一块蛋糕"

1. **每出一个区块**，系统产出 `MetaNodePerBlock` 个 MetaNode（比如 100 个）。
2. 这块"蛋糕"先按**池子权重**切给各个池子。
   例：ETH 池权重 20、ERC20 池权重 5，总权重 25 → ETH 池每区块分到 100 × 20/25 = 80 个，ERC20 池分到 20 个。
3. 每个池子分到的那份，再按**用户质押量占池子总量的比例**切给池子里的用户。
   例：ETH 池总共 40 ETH，你存了 10 ETH → 你每区块分到 80 × 10/40 = 20 个。

所以，用户在某段时间内的奖励 = Σ（每个区块）`MetaNodePerBlock × 池权重/总权重 × 你的质押量/池子总质押量`。

### 6.2 难点：不能每个区块给每个人记账

链上每个区块给每个用户都更新一次余额，gas 费会高到无法承受。所以合约用了 DeFi 里非常经典的 **"累计每份收益"（accRewardPerShare）** 算法（源自 SushiSwap 的 MasterChef）。

核心思想：**不记录"每个人赚了多少"，只记录"从开始到现在，每 1 个质押币累计赚了多少 MetaNode"**，这个数叫 `accMetaNodePerST`。

- 它只会增加，不会减少。
- 只有在有人操作这个池子时（存、取、领），才顺手把它更新一下（`updatePool`）。

有了它，任何人在任何时刻的总应得奖励都可以一步算出：

```
你应得的总奖励 = 你的质押量 × accMetaNodePerST
```

但这里有个问题：你是**中途**加入的，不该分到加入之前的收益。所以要减掉你加入时的"起始线"：

```
你待领取的奖励 = 你的质押量 × accMetaNodePerST（现在） − 起始线
```

这个"起始线"在代码里叫 **`finishedMetaNode`**（业内通常叫 `rewardDebt` 奖励债务）。

> ⚠️ 代码注释把 `finishedMetaNode` 写成"已经领取的 MetaNode 数量"，**这个说法不准确**。它真正的含义是："按当前质押量和当前 acc 计算，你'不该拿'的那部分基数"。每次质押量变化后都会被重设为 `stAmount × accMetaNodePerST`。

### 6.3 三个核心公式

**公式 ①：池子更新（`updatePool`）** —— 把池子账本推进到当前区块

```
区块奖励总额   multiplier     = (当前区块 − lastRewardBlock) × MetaNodePerBlock
                               （区间会被截断在 [startBlock, endBlock] 内，见 getMultiplier）
本池分到的     totalMetaNode  = multiplier × poolWeight ÷ totalPoolWeight
每币新增收益   Δacc           = totalMetaNode × 1e18 ÷ pool.stTokenAmount
累计每币收益   accMetaNodePerST += Δacc
             lastRewardBlock  = 当前区块
```

**公式 ②：用户待领取奖励**

```
待领取 = user.stAmount × accMetaNodePerST ÷ 1e18 − user.finishedMetaNode + user.pendingMetaNode
```

- 前半部分 `stAmount × acc ÷ 1e18 − finishedMetaNode`：**上次结算后**新产生的奖励。
- `pendingMetaNode`：以前已经结算好、但还没领走的奖励（由追加质押、unstake 时暂存进来）。

**公式 ③：重设起始线**（每次质押量变化后、每次领奖后执行）

```
user.finishedMetaNode = user.stAmount × accMetaNodePerST ÷ 1e18
```

> **为什么乘 1e18 又除 1e18？**
> Solidity 没有小数。`totalMetaNode ÷ stTokenAmount` 很可能是 0.xxx，直接除会变成 0。所以先乘 `1e18`（代码里写作 `1 ether`）放大，存进 `accMetaNodePerST`，算用户奖励时再除回来。这是一种"定点小数"技巧，精度 18 位。

### 6.4 手算例子（强烈建议跟着算一遍）

**设定**：只有 1 个 ETH 池（独享 100% 权重），`MetaNodePerBlock = 100`。为了好算，下面 acc 用"每 1 ETH 赚多少 MetaNode"表示（省略 1e18 缩放）。

| 区块 | 事件 | 池子更新 | acc | 用户 A | 用户 B |
| --- | --- | --- | --- | --- | --- |
| 100 | A 存 10 ETH | 池子原本为空，acc 不变 | 0 | stAmount=10，finished=10×0=**0** | — |
| 110 | B 存 30 ETH | 过了 10 区块，产出 1000，池里只有 A 的 10 ETH → Δacc = 1000/10 = **100** | 100 | 不变 | stAmount=30，finished=30×100=**3000** |
| 120 | A 领奖 `claim` | 又过 10 区块，产出 1000，池里共 40 ETH → Δacc = 1000/40 = **25** | 125 | 待领 = 10×125 − 0 = **1250** ✅ 领走；finished 重设为 1250 | 不变 |
| 120 | （查询 B） | — | 125 | — | 待领 = 30×125 − 3000 = **750** |

**验算**：
- 区块 100～110：只有 A，A 独得 1000。
- 区块 110～120：A 占 10/40，得 250；B 占 30/40，得 750。
- A 合计 1250，B 合计 750，总和 2000 = 20 个区块 × 100。✅ 一分不差。

注意 B 的 `finished = 3000` 正是"如果 B 从第 0 天就在，他本该拿但实际不该拿的那部分"，减掉它，B 就只拿到了自己加入后的收益。

### 6.5 多池例子：权重如何分配

设 `MetaNodePerBlock = 100`：

| 池子 | 质押币 | poolWeight | 每区块分到的 MetaNode |
| --- | --- | --- | --- |
| pid 0 | ETH | 20 | 100 × 20/25 = 80 |
| pid 1 | TST | 5 | 100 × 5/25 = 20 |
| 合计 | | totalPoolWeight = 25 | 100 |

不同池子之间的奖励互不影响；同一用户在不同池子的数据也完全独立（`user[pid][地址]`）。

### 6.6 领取奖励 `claim(_pid)` 流程

```mermaid
sequenceDiagram
    actor User as 用户
    participant Stake as MetaNodeStake
    participant Token as MetaNodeToken
    User->>Stake: claim(0)
    Stake->>Stake: 检查：全局未暂停 / pid 有效 / 领奖未暂停
    Stake->>Stake: ① updatePool(0)
    Stake->>Stake: ② 待领 = stAmount×acc/1e18 − finished + pendingMetaNode
    Stake->>Stake: ③ 先更新 finishedMetaNode = stAmount×acc/1e18（CEI）
    Stake->>Stake: ④ 计算实际可发 paid = min(待领, 合约 MetaNode 余额)<br/>未发差额保留：pendingMetaNode = 待领 − paid
    Stake-->>User: 事件 Claim(user, 0, paid)
    alt paid > 0
        Stake->>Token: MetaNode.safeTransfer(user, paid)
    end
```

- 待领为 0 时交易**不会失败**，只是不转账，仍会触发 `Claim` 事件（金额 0）。
- 领奖不影响本金，本金继续计息。
- 已经全部 unstake 的用户，只要还有 `pendingMetaNode`，也能 `claim`。

### 6.7 边界情况与注意事项

| 情况 | 实际行为 |
| --- | --- |
| 在 `startBlock` 之前质押 | 能存进去，`getMultiplier` 截断后 `_from >= _to` 直接返回 0，不会报错，此前不产生奖励 |
| 超过 `endBlock` | `getMultiplier` 截断后返回 0，不再产生新奖励；用户仍可正常 `pendingMetaNode`、`unstake`、`claim`、`withdraw` |
| 池子里没人质押时 | 这段时间的奖励**没人拿**（`lastRewardBlock` 照样前移，acc 不增加），这部分 MetaNode 永远留在合约里 |
| 合约 MetaNode 余额不足 | `claim` 仅发放当前可用余额 `paid`（使用 `SafeERC20.safeTransfer`），差额 `pending - paid` 保留在 `user.pendingMetaNode`，库存补足后可继续领取；`Claim` 事件记录实际发放的 `paid` |
| 管理员调整 `poolWeight` / `MetaNodePerBlock` / `endBlock` | `setMetaNodePerBlock` 与 `setEndBlock` 内部会自动先调用 `massUpdatePools()` 结算历史区块；`addPool` / `setPoolWeight` 建议传 `withUpdate = true` |
| 整数除法 | 每次计算都会向下取整，会有极少量"灰尘"误差留在合约里 |

### 6.8 前端如何显示"实时可领奖励"

前端 [useRewards.ts](stake-fe/src/hooks/useRewards.ts) 调用只读函数 **`pendingMetaNode(pid, user)`**（每 15 秒轮询一次，操作后立即刷新）。它在不改链上状态的前提下，用"假如现在 updatePool"的方式模拟算出最新值（即公式 ②）。
合约还提供 `pendingMetaNodeByBlockNumber(pid, user, blockNumber)`，可以估算到某个指定区块时的奖励。

---

## 7. 权限控制机制

### 7.1 采用的方案

使用 OpenZeppelin 的 **AccessControl（基于角色的访问控制，RBAC）**：每个角色是一个 `bytes32` 标识，一个地址可以同时拥有多个角色，函数上用 `onlyRole(角色)` 限制谁能调用。

### 7.2 角色定义

| 角色 | 标识值 | 初始持有人 | 职责 |
| --- | --- | --- | --- |
| `DEFAULT_ADMIN_ROLE` | `0x00` | 部署者 | 所有角色的"管理员角色"：可以 `grantRole` / `revokeRole` 任何角色 |
| `ADMIN_ROLE` | `keccak256("admin_role")` | 部署者 | 业务运营：管理池子、参数、暂停开关 |
| `UPGRADE_ROLE` | `keccak256("upgrade_role")` | 部署者 | 合约升级 |

三个角色在 `initialize` 时全部授予部署者（`msg.sender`）。之后可通过 AccessControl 自带的函数调整：

| 函数 | 谁能调 | 作用 |
| --- | --- | --- |
| `grantRole(role, account)` | 该角色的管理角色（默认 `DEFAULT_ADMIN_ROLE`） | 授予角色 |
| `revokeRole(role, account)` | 同上 | 撤销角色 |
| `renounceRole(role, 自己)` | 角色持有人本人 | 主动放弃角色 |
| `hasRole(role, account)` | 任何人（只读） | 查询 |

### 7.3 函数权限矩阵

| 函数 | 任何人 | ADMIN_ROLE | UPGRADE_ROLE | 额外条件 |
| --- | :-: | :-: | :-: | --- |
| `depositETH` / `deposit` | ✅ | | | `nonReentrant` + 全局未暂停 + `checkPid` |
| `unstake` / `withdraw` | ✅ | | | `nonReentrant` + 全局未暂停 + `checkPid` + 提现未暂停 |
| `claim` | ✅ | | | `nonReentrant` + 全局未暂停 + `checkPid` + 领奖未暂停 |
| `updatePool(pid)` / `massUpdatePools()` | ✅ | | | 无（任何人都能帮忙更新池子账本，无害） |
| 所有 view 查询函数 | ✅ | | | 无 |
| `addPool` | | ✅ | | `block.number < endBlock`，权重 > 0，锁定期 > 0，禁止重复代币 |
| `updatePool(pid, minDeposit, lockBlocks)` | | ✅ | | pid 有效，锁定期 > 0 |
| `setPoolWeight` | | ✅ | | 权重 > 0 |
| `setMetaNode` | | ✅ | | — |
| `setStartBlock` / `setEndBlock` | | ✅ | | 保证 start ≤ end（`setEndBlock` 自动先结算各池） |
| `setMetaNodePerBlock` | | ✅ | | > 0（自动先结算各池） |
| `pause` / `unpause` | | ✅ | | 全局暂停 / 恢复（OZ `PausableUpgradeable`） |
| `pauseWithdraw` / `unpauseWithdraw` | | ✅ | | 状态需相反 |
| `pauseClaim` / `unpauseClaim` | | ✅ | | 状态需相反 |
| `upgradeToAndCall`（升级） | | | ✅ | 由 `_authorizeUpgrade` 校验 |

> 注意：`updatePool` 有两个**同名不同参数**的版本——1 个参数的是公开的"更新奖励账本"，3 个参数的是管理员"修改池子配置"。它们职责完全不同，阅读代码时别混淆。

### 7.4 暂停开关：三层设计

| 开关 | 变量 | 控制范围 | 开 / 关 函数 |
| --- | --- | --- | --- |
| 全局暂停 | `paused()`（来自 PausableUpgradeable） | 存、解押、提取、领奖全部 | `pause()` / `unpause()`（仅 `ADMIN_ROLE`） |
| 提现暂停 | `withdrawPaused` | `unstake` + `withdraw` | `pauseWithdraw` / `unpauseWithdraw` |
| 领奖暂停 | `claimPaused` | `claim` | `pauseClaim` / `unpauseClaim` |

**设计意图**：出现异常（比如发现漏洞）时，管理员可以单独冻结"出金"相关操作，而不影响其他功能，给修复和升级留出时间。

### 7.5 合约升级

- 方式：UUPS。升级函数 `upgradeToAndCall(newImpl, data)` 继承自 `UUPSUpgradeable`，内部调用 `_authorizeUpgrade`，只有 `UPGRADE_ROLE` 可通过。
- 推荐用 `openzeppelin-foundry-upgrades`（已封装在 [script/Upgrade.s.sol](stake-contract/script/Upgrade.s.sol)），通过 `@openzeppelin/upgrades-core` 自动检查新旧版本**存储布局是否兼容**。
- **升级的红线**：新版本只能在现有状态变量**末尾**新增变量，不能删除、调换顺序或修改已有变量 / 结构体字段的类型，否则数据会错乱（见 8.6）。

### 7.6 权限相关的运营建议

- 生产环境不要让一个普通私钥（EOA）同时持有三个角色。建议：`DEFAULT_ADMIN_ROLE` 和 `UPGRADE_ROLE` 交给多签钱包（如 Safe）+ 时间锁；`ADMIN_ROLE` 给运营多签。
- 一旦 `DEFAULT_ADMIN_ROLE` 被 `renounce` 且无人持有，就再也无法调整角色，操作前务必确认。

---

## 8. 数据存储结构

### 8.1 全局状态变量

| 变量 | 类型 | 含义 | 由谁修改 |
| --- | --- | --- | --- |
| `startBlock` | `uint256` | 奖励开始区块 | `initialize` / `setStartBlock` |
| `endBlock` | `uint256` | 奖励结束区块 | `initialize` / `setEndBlock` |
| `MetaNodePerBlock` | `uint256` | 每区块产出的 MetaNode 总量（单位：wei，即 1e18 = 1 枚） | `initialize` / `setMetaNodePerBlock` |
| `withdrawPaused` | `bool` | 提现是否暂停 | `pauseWithdraw` / `unpauseWithdraw` |
| `claimPaused` | `bool` | 领奖是否暂停 | `pauseClaim` / `unpauseClaim` |
| `MetaNode` | `IERC20` | 奖励代币合约地址 | `initialize` / `setMetaNode` |
| `totalPoolWeight` | `uint256` | 所有池子权重之和 | `addPool` / `setPoolWeight` |
| `pool` | `Pool[]` | 所有质押池，数组下标就是 `pid` | `addPool` / 各种更新 |
| `user` | `mapping(uint256 => mapping(address => User))` | 池子编号 → 用户地址 → 用户信息 | 用户各类操作 |

常量（不占存储槽）：`ADMIN_ROLE`、`UPGRADE_ROLE`、`ETH_PID = 0`。

### 8.2 Pool（质押池）

| 字段 | 类型 | 含义 | 小白解读 |
| --- | --- | --- | --- |
| `stTokenAddress` | `address` | 质押代币地址 | `0x000…0` 表示 ETH；否则是某个 ERC20 合约地址 |
| `poolWeight` | `uint256` | 权重 | 决定这个池子能分到全部奖励的多大比例 |
| `lastRewardBlock` | `uint256` | 上次更新奖励账本的区块 | "账本记到哪一页了" |
| `accMetaNodePerST` | `uint256` | 每 1 个质押币累计可得的 MetaNode（×1e18） | 第 6 章的核心变量，只增不减 |
| `stTokenAmount` | `uint256` | 池子里当前计息的质押总量 | 已 `unstake` 的部分不算在内 |
| `minDepositAmount` | `uint256` | 单次最小质押量 | 防止粉尘存款 |
| `unstakeLockedBlocks` | `uint256` | 解除质押后的锁定区块数 | 赎回到账期 |

### 8.3 User（用户在某个池子的信息）

| 字段 | 类型 | 含义 | 小白解读 |
| --- | --- | --- | --- |
| `stAmount` | `uint256` | 用户当前计息中的质押量 | 已申请 unstake 的部分不算 |
| `finishedMetaNode` | `uint256` | 奖励起始线（rewardDebt） | 见 6.2，**不是**"已领取总额" |
| `pendingMetaNode` | `uint256` | 已结算、暂存待领的奖励 | 追加质押 / unstake 时把当时的奖励放这里，`claim` 时清零 |
| `requests` | `UnstakeRequest[]` | 解除质押申请队列 | 按申请时间先后排列 |

### 8.4 UnstakeRequest（解除质押申请）

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `amount` | `uint256` | 本次申请取回的数量 |
| `unlockBlocks` | `uint256` | 到达这个区块高度后才能取（= 申请时区块 + 池子的 `unstakeLockedBlocks`） |

### 8.5 结构关系图

```mermaid
erDiagram
    MetaNodeStake ||--o{ Pool : "pool[] (下标 = pid)"
    MetaNodeStake ||--o{ User : "user[pid][address]"
    User ||--o{ UnstakeRequest : "requests[]"
    Pool {
        address stTokenAddress
        uint256 poolWeight
        uint256 lastRewardBlock
        uint256 accMetaNodePerST
        uint256 stTokenAmount
        uint256 minDepositAmount
        uint256 unstakeLockedBlocks
    }
    User {
        uint256 stAmount
        uint256 finishedMetaNode
        uint256 pendingMetaNode
    }
    UnstakeRequest {
        uint256 amount
        uint256 unlockBlocks
    }
```

**举例**：`user[1][0xAbc…]` 表示地址 `0xAbc…` 在 1 号池（比如 TST 池）的质押信息。同一个地址在不同池子的数据彼此独立。

### 8.6 用户资金在合约里的三种状态

```
              deposit                   unstake                    withdraw
用户钱包 ───────────────► 计息中 ─────────────────► 锁定中 ──────────────────► 用户钱包
                       (stAmount)             (requests 未到期)
                                                    │ 到期
                                                    ▼
                                              可提取 (requests 已到期)
```

合约持有的某池代币总量 ≈ `pool.stTokenAmount`（计息中）+ 所有用户 `requests` 中尚未 withdraw 的金额。

### 8.7 存储相关注意事项（升级必读）

- 合约使用 OpenZeppelin v5 的可升级合约，父合约（AccessControl、Pausable 等）的数据存放在 **ERC-7201 命名空间存储槽**中，不占用本合约的顺序槽位。
- 本合约自己的状态变量按声明顺序占槽：`startBlock → endBlock → MetaNodePerBlock → withdrawPaused/claimPaused（打包在同一个槽）→ MetaNode → totalPoolWeight → pool → user`。升级时**只能在 `user` 之后追加**新变量。
- 结构体 `Pool`、`User` 存在数组 / mapping 里，**也不能在中间插入字段**，只能末尾追加且要谨慎评估。
- 公共 getter `user(pid, addr)` **不会返回** `requests` 数组（Solidity 自动 getter 会跳过动态数组），要查锁定情况用 `withdrawAmount`。

---

## 9. 接口清单（函数 + 事件）

### 9.1 用户写操作

| 函数 | 参数 | 修饰器 / 前置条件 | 作用 | 事件 |
| --- | --- | --- | --- | --- |
| `depositETH()` payable | `msg.value` | nonReentrant, whenNotPaused, checkPid(0) | 质押 ETH 到 pid 0 | `Deposit` |
| `deposit(_pid, _amount)` | 池编号、数量 | nonReentrant, whenNotPaused, checkPid, 先 approve | 质押 ERC20（金额 ≥ minDepositAmount） | `Deposit` |
| `unstake(_pid, _amount)` | 池编号、数量 | nonReentrant, whenNotPaused, checkPid, whenNotWithdrawPaused | 申请解除质押 | `RequestUnstake` |
| `withdraw(_pid)` | 池编号 | nonReentrant, whenNotPaused, checkPid, whenNotWithdrawPaused | 提取全部已解锁本金 | `Withdraw` |
| `claim(_pid)` | 池编号 | nonReentrant, whenNotPaused, checkPid, whenNotClaimPaused | 领取 MetaNode 奖励 | `Claim` |
| `updatePool(_pid)` | 池编号 | checkPid | 把池子奖励账本更新到当前区块 | `UpdatePool` |
| `massUpdatePools()` | — | — | 更新所有池（池多时 gas 很高） | `UpdatePool` × N |

### 9.2 管理员写操作

| 函数 | 参数 | 权限 | 作用 | 事件 |
| --- | --- | --- | --- | --- |
| `initialize(MetaNode, start, end, perBlock)` | — | 只能调用一次 | 初始化并授予部署者全部角色 | `SetMetaNode` |
| `addPool(token, weight, minDeposit, lockBlocks, withUpdate)` | 第 1 个池 token 必须为 `0x0`，之后非 `0x0` 且不可重复；weight > 0、lockBlocks > 0 | ADMIN | 新增质押池 | `AddPool` |
| `updatePool(pid, minDeposit, lockBlocks)` | lockBlocks > 0 | ADMIN | 修改最小质押量和锁定期 | `UpdatePoolInfo` |
| `setPoolWeight(pid, weight, withUpdate)` | weight > 0 | ADMIN | 修改池权重 | `SetPoolWeight` |
| `setMetaNode(token)` | — | ADMIN | 更换奖励代币 | `SetMetaNode` |
| `setStartBlock(block)` / `setEndBlock(block)` | start ≤ end（`setEndBlock` 自动先结算各池） | ADMIN | 调整奖励区间 | `SetStartBlock` / `SetEndBlock` |
| `setMetaNodePerBlock(amount)` | > 0（自动先结算各池） | ADMIN | 调整每区块产出 | `SetMetaNodePerBlock` |
| `pause` / `unpause` | — | ADMIN | 全局暂停 / 恢复 | `Paused` / `Unpaused`（OZ） |
| `pauseWithdraw` / `unpauseWithdraw` | — | ADMIN | 暂停 / 恢复提现 | `PauseWithdraw` / `UnpauseWithdraw` |
| `pauseClaim` / `unpauseClaim` | — | ADMIN | 暂停 / 恢复领奖 | `PauseClaim` / `UnpauseClaim` |
| `upgradeToAndCall(impl, data)` | — | UPGRADE | 升级合约 | `Upgraded`（OZ） |

> `withUpdate` 参数：传 `true` 会先执行 `massUpdatePools()` 把所有池子账本结算到当前区块，再修改权重。**强烈建议总是传 `true`**，否则修改前那段时间的奖励会按新权重计算，导致分配不准。

### 9.3 只读查询

| 函数 | 返回 | 用途 |
| --- | --- | --- |
| `poolLength()` | 池子数量 | 遍历池子 |
| `pool(pid)` | Pool 的 7 个字段 | 展示池子信息 |
| `user(pid, addr)` | `stAmount, finishedMetaNode, pendingMetaNode`（不含 requests） | 底层数据 |
| `stakingBalance(pid, addr)` | 用户计息中的质押量 | 展示"我的质押" |
| `pendingMetaNode(pid, addr)` | 实时可领奖励 | **展示"可领奖励"应使用这个** |
| `pendingMetaNodeByBlockNumber(pid, addr, block)` | 指定区块时的可领奖励 | 预估收益 |
| `withdrawAmount(pid, addr)` | `(申请总额, 已解锁可提额)` | 提现页展示 |
| `getMultiplier(from, to)` | 区间内的总奖励（截断到 start/end） | 内部计算 / 调试 |
| `startBlock` / `endBlock` / `MetaNodePerBlock` / `totalPoolWeight` / `MetaNode` / `withdrawPaused` / `claimPaused` | 对应值 | 展示活动参数 |
| `paused()` / `hasRole()` | — | OZ 继承 |

### 9.4 事件列表

| 事件 | 触发时机 | 关键字段 |
| --- | --- | --- |
| `Deposit(user, poolId, amount)` | 质押 | 用户、池、数量 |
| `RequestUnstake(user, poolId, amount)` | 申请解押 | 用户、池、数量 |
| `Withdraw(user, poolId, amount, blockNumber)` | 提取本金（金额可能为 0） | 用户、池、数量、区块 |
| `Claim(user, poolId, MetaNodeReward)` | 领奖（金额可能为 0；记录的是**实际发放**金额 `paid`，余额不足时未发差额保留在 `pendingMetaNode`） | 用户、池、实际到账奖励 |
| `UpdatePool(poolId, lastRewardBlock, totalMetaNode)` | 池子账本更新 | 本次分给该池的奖励 |
| `AddPool(...)` / `UpdatePoolInfo(...)` / `SetPoolWeight(...)` | 池子管理 | — |
| `SetMetaNode` / `SetStartBlock` / `SetEndBlock` / `SetMetaNodePerBlock` | 参数调整 | — |
| `PauseWithdraw` / `UnpauseWithdraw` / `PauseClaim` / `UnpauseClaim` | 开关变化 | — |

---

## 10. 前端交互说明

前端位于 [stake-fe/](stake-fe/)，技术栈 Next.js 15 + React 19 + wagmi + viem + RainbowKit + TailwindCSS。合约地址、RPC 地址和 WalletConnect Project ID 均通过环境变量配置（见 [env.ts](stake-fe/src/utils/env.ts) 与 [.env.example](stake-fe/.env.example)）。

前端通过全局 [PoolContext.tsx](stake-fe/src/context/PoolContext.tsx) 动态读取 `poolLength()` 并加载所有质押池（ETH 池与任意 ERC20 池，自动读取 ERC20 `symbol()` / `decimals()`）以及合约暂停状态（`paused` / `withdrawPaused` / `claimPaused`），三个核心页面共用 [PoolSelector.tsx](stake-fe/src/components/PoolSelector.tsx) 自由切换池子。

| 模块 / 页面 | 文件 | 调用的合约函数与能力 |
| --- | --- | --- |
| 多池与状态 Context | [PoolContext.tsx](stake-fe/src/context/PoolContext.tsx) | 读 `poolLength`、`totalPoolWeight`、`pool(pid)`、`MetaNode`、`paused` / `withdrawPaused` / `claimPaused` 及 ERC20 `symbol`/`decimals` |
| 多池选择器 | [PoolSelector.tsx](stake-fe/src/components/PoolSelector.tsx) | 切换当前 `pid`、展示各池权重占比 / TVL / 锁定期、展示暂停告警横幅 |
| 首页（质押） | [home/page.tsx](stake-fe/src/pages/home/page.tsx) | 展示**用户个人质押量** + 池 TVL + 最小质押门槛；ETH 池调 `depositETH`，ERC20 池先检查 `allowance` 按需 `approve` 再 `deposit(pid, amount)`；支持直接 `claim(pid)` |
| 提现 | [withdraw/index.tsx](stake-fe/src/pages/withdraw/index.tsx) | 读 `stakingBalance(pid, addr)`、`withdrawAmount(pid, addr)`，动态展示当前池 `unstakeLockedBlocks` 换算时间，发起 `unstake(pid, amount)` 与 `withdraw(pid)`（每 15 秒刷新） |
| 领奖 | [claim/index.tsx](stake-fe/src/pages/claim/index.tsx) | 实时展示 `pendingMetaNode(pid, addr)` 与当前池质押量，支持 `claim(pid)`、手动刷新及一键添加 MetaNode 到 MetaMask |
| 数据 Hook | [useRewards.ts](stake-fe/src/hooks/useRewards.ts) | 读 `pendingMetaNode(pid, addr)` 与 `stakingBalance(pid, addr)`，按对应池子 `decimals` 格式化，每 15 秒自动刷新 |

用户典型操作路径：

```
连接钱包 → 选择质押池（ETH 或 ERC20）
        → 首页输入数量 → [ERC20 首次自动 approve] → depositETH / deposit → 等待确认
        → （随时）领奖页 / 首页 claim
        → 提现页 unstake → 等待动态显示的锁定期 → 提现页 withdraw
```

---

## 11. 部署与运维流程

### 11.1 部署步骤（Foundry，对应 [script/Deploy.s.sol](stake-contract/script/Deploy.s.sol) 与 [script/AddPool.s.sol](stake-contract/script/AddPool.s.sol)）

1. 在 `stake-contract/` 配置 `.env`（模板见 [.env.example](stake-contract/.env.example)）：`SEPOLIA_RPC_URL`、`ETHERSCAN_API_KEY`，Windows 下必填 `OPENZEPPELIN_BASH_PATH="C:/Program Files/Git/bin/bash.exe"`。
2. `npm install` 安装 `@openzeppelin/upgrades-core`（仅用于升级安全校验），使用 `cast wallet import deployer --interactive` 导入加密 keystore。
3. 运行 `npm run deploy:sepolia`（本地用 `npm run deploy:anvil`），脚本会：
   - 部署 `MetaNodeToken`（或复用 `METANODE_TOKEN` 环境变量）；
   - 通过 `Upgrades.deployUUPSProxy` 自动校验存储布局并部署 `MetaNodeStake` 代理（默认 `startBlock = block.number`、`endBlock = 999999999999`、`MetaNodePerBlock = 1e18`）；
   - 将部署者持有的全部 `MetaNode` 转入质押合约作为奖励库存；
   - 自动写入 `stake-contract/deployments/<chainId>.json` 并在 Etherscan 验证合约。
4. 运行 `STAKE_PROXY=<proxy> npm run addpool:sepolia`：
   - 第 1 次自动添加 ETH 池（pid 0，默认权重 500，最小质押 100 wei，锁定 20 区块）；
   - 第 2 次及以后添加 ERC20 池（未指定 `POOL_TOKEN` 时自动部署 `TestERC20`）。
5. 如需升级已有代理：运行 `STAKE_PROXY=<proxy> npm run upgrade:sepolia`（对应 [script/Upgrade.s.sol](stake-contract/script/Upgrade.s.sol)）。
6. 合约变更后，将最新代理地址写入 `stake-fe/.env` 的 `NEXT_PUBLIC_STAKE_ADDRESS`（当前 Sepolia 部署见 [deployments/11155111.json](stake-contract/deployments/11155111.json)：`0x7Ef6a10Ba2f62A44d7533A9d8E4899Ad9917c086`），如有 ABI 变更同步更新 [stake-fe/src/assets/abis/stake.ts](stake-fe/src/assets/abis/stake.ts)。

### 11.2 日常运维要点

| 事项 | 操作 | 注意 |
| --- | --- | --- |
| 奖励库存监控 | 定期检查 `MetaNode.balanceOf(质押合约)` | 库存 ≥ 剩余区块数 × `MetaNodePerBlock` 才能一次性兑付；不足时差额会保留在 `pendingMetaNode` 待补足后继续领取 |
| 新增池子 | `addPool(..., withUpdate=true)` | 合约已强制禁止重复添加同一代币、禁止 `poolWeight == 0` 和 `lockBlocks == 0` |
| 调权重 | `setPoolWeight(..., withUpdate=true)` | 建议始终传 `true` 先结算各池 |
| 调产出速率 / 结束区块 | `setMetaNodePerBlock` / `setEndBlock` | 合约内部已自动先调用 `massUpdatePools()` 结算历史区块 |
| 紧急情况 | `pause()`（全局冻结）或 `pauseWithdraw` / `pauseClaim` | 修复并验证存储兼容性后通过 `Upgrade.s.sol` 升级再恢复 |

---

## 12. 问题修复记录与剩余设计边界

> 2026-11-19 与 2026-12-16 已分两批修复了早期代码审阅中发现的全部高/中危合约缺陷及前端交互问题，并由 Foundry 44 项测试（含 OZ `upgrades-core` 存储布局比对及 Legacy 代理升级回归测试）和前端 TypeScript / Next.js 构建验证通过。

### 12.1 已修复的合约问题

| 原问题 | 修复方式 | 对应回归测试 |
| --- | --- | --- |
| 【高】过 `endBlock` 后池子第二次操作永久 revert | `getMultiplier` 截断后若 `_from >= _to` 直接返回 `0`（同时覆盖 `startBlock` 之前边界） | `test_AfterEndBlockPoolDoesNotLockUp`、`test_BeforeStartBlockOperationsWork` |
| 【中】全局暂停无入口 | 新增 `pause()` / `unpause()`（`ADMIN_ROLE`），`initialize` 补 `__Pausable_init()` | `test_PauseBlocksUserActions`、`test_RevertWhen_NonAdminPauses` |
| 【中】奖励余额不足时差额永久丢失 + 未用 `SafeERC20` | 删除 `_safeMetaNodeTransfer`，改用 `MetaNode.safeTransfer`，仅发放 `paid = min(pending, balance)`，差额保留在 `pendingMetaNode`，`Claim` 事件记录 `paid` | `test_ClaimWithInsufficientRewardBalanceKeepsRemainder`、`test_ClaimEmitsActualPaidAmount` |
| 【中】缺少重入保护与 CEI 违规 | 继承 `ReentrancyGuardUpgradeable`，5 个用户写函数加 `nonReentrant`，统一先更新状态/发事件再外部转账 | `test_ReentrancyIsBlockedOnEthWithdraw` |
| 【中】实现合约未禁用初始化 | 构造函数调用 `_disableInitializers()` | `test_RevertWhen_InitializeImplementationDirectly` |
| 【中】`setMetaNodePerBlock` / `setEndBlock` 未先结算各池 | 修改参数前自动调用 `massUpdatePools()` | `test_SetMetaNodePerBlockUpdatesPoolsFirst` |
| 【中】`addPool` 允许重复代币和 0 权重；3 参数 `updatePool` 允许 0 锁定期 | 补充 `duplicate staking token`、`invalid pool weight`、`invalid withdraw locked blocks` 校验 | `test_RevertWhen_AddDuplicatePool`、`test_RevertWhen_AddPoolWithZeroWeight`、`test_RevertWhen_UpdatePoolWithZeroLockBlocks` |
| 【中】缩短锁定期后 `withdraw` 被未到期旧请求阻塞 | `withdraw` 改为单次遍历保序过滤全部 `unlockBlocks <= block.number` 的请求，与 `withdrawAmount` 口径一致 | `test_WithdrawWhenLockPeriodShortenedUnlocksLaterRequestFirst` |
| 【低】`deposit` / `depositETH` 最小额判断不一致、`depositETH` 缺 `checkPid`、注释误导 | 统一为 `>= minDepositAmount`、`depositETH` 补 `checkPid(ETH_PID)`、修正注释 | `test_DepositErc20ExactMinimum`、`test_RevertWhen_DepositETHBeforePoolAdded` |

> **链上升级提示**：若 Sepolia 上仍在使用旧版实现合约（[deployments/11155111.json](stake-contract/deployments/11155111.json) 指向 2026-11-19 部署的代理），可直接执行 `STAKE_PROXY=0x7Ef6a10Ba2f62A44d7533A9d8E4899Ad9917c086 npm run upgrade:sepolia` 将代理无损升级至最新实现（已通过 `test_FixedVersionIsUpgradeSafeFromLegacy` 与 `test_UpgradeFromLegacyKeepsStateAndEnablesFixes` 存储兼容性验证）。

### 12.2 已修复的前端与工程问题

| 原问题 | 修复方式 |
| --- | --- |
| 奖励显示不实时（读 `user()[2]` 暂存值） | [useRewards.ts](stake-fe/src/hooks/useRewards.ts) 改为调用实时 `pendingMetaNode(pid, addr)`，15 秒轮询 |
| `Pool` 整数参数被错误除以 `1e18` | [PoolContext.tsx](stake-fe/src/context/PoolContext.tsx) 保留原始 `bigint`，仅对代币数量按各自 `decimals` 格式化 |
| 首页 `Staked Amount` 误展示全池 TVL | [home/page.tsx](stake-fe/src/pages/home/page.tsx) 改为展示用户个人质押量，并单独显示 Pool TVL 与 Min Deposit |
| 仅硬编码 `Pid = 0`（无多池/ERC20 入口） | 新增 `PoolContext` + `PoolSelector`，三页全面支持 ETH / ERC20 多池切换，ERC20 质押自动检查 `allowance` 后按需 `approve` |
| 提现页锁定期写死 `20 min cooldown` | 动态读取池子 `unstakeLockedBlocks` 并换算展示（如 `20 blocks (~4 min)`） |
| 合约地址 / ABI 过时、硬编码 Infura Key、`.env` 未进 `.gitignore` | 同步最新 ABI 与 Sepolia 代理地址，RPC / WalletConnect ID 改为环境变量（附 `.env.example`），`.gitignore` 忽略 `.env` |
| `react-toastify` v11 类型报错及构建期强依赖 Google Fonts | 移除 `_app.tsx` 废弃的 `bodyClassName`，`theme.ts` 改用本地字体栈，支持离线生产构建 |

### 12.3 仍保留的设计边界与后续优化方向

以下属于产品/架构层面的取舍，当前未纳入本次 bugfix，后续进入主网生产前可按需演进：

| 事项 | 说明 |
| --- | --- |
| 空置期奖励无回收函数 | 池子 `stTokenAmount == 0` 期间未分配的 MetaNode 滞留合约，生产环境可考虑增加管理员回收（需扣除已承诺未领取的奖励负债） |
| `requests` 队列无长度上限 | 单个用户频繁小额 `unstake` 会增加 `withdraw` / `withdrawAmount` 的循环 gas，可按需增加单用户最大队列长度限制或限制最小解押额 |
| 无 `emergencyWithdraw` | 暂无放弃奖励直接紧急提本金的逃生通道 |
| 正式活动区间与多签治理 | 部署默认 `endBlock = 999999999999` 适合测试网；主网部署应设置真实区块区间，并将 `DEFAULT_ADMIN_ROLE` / `UPGRADE_ROLE` 移交多签 + Timelock |
| 前端领奖历史（Reward History） | 链上已发出完整的 `Claim` / `Deposit` / `Withdraw` 事件，前端暂未接入 Subgraph / 日志索引展示历史流水 |

---

## 13. 术语表

| 术语 | 解释 |
| --- | --- |
| 质押（Stake / Deposit） | 把代币锁进合约以获得奖励 |
| 解除质押（Unstake） | 申请取回质押的代币，进入锁定期 |
| 提现（Withdraw） | 锁定期结束后把代币真正转回钱包 |
| 领奖（Claim） | 把累计的 MetaNode 奖励转到钱包 |
| 质押池（Pool） / pid | 一种质押代币对应一个池子；pid 是池子在数组中的编号，从 0 开始 |
| 权重（poolWeight） | 决定池子分得全部奖励的比例 |
| 区块（Block） | 区块链的"时间单位"，以太坊约 12 秒一个 |
| `MetaNodePerBlock` | 每个区块全系统产出的 MetaNode 总量 |
| `accMetaNodePerST` | 每 1 个质押币从开始到现在累计可得的奖励（×1e18） |
| rewardDebt / `finishedMetaNode` | 奖励起始线，用于扣除用户加入前的历史收益 |
| wei | 以太坊最小单位，1 ETH = 10^18 wei；18 位小数的 ERC20 同理 |
| ERC20 | 以太坊上同质化代币的通用标准 |
| approve / transferFrom | ERC20 的授权机制：先授权，合约才能从你的钱包划币 |
| UUPS 代理 | 一种可升级合约模式，升级权限由实现合约控制 |
| RBAC / AccessControl | 基于角色的权限控制 |
| 重入攻击 | 恶意合约在收到转账时回调原合约、重复执行逻辑的攻击手法 |
| Sepolia | 以太坊官方测试网 |
