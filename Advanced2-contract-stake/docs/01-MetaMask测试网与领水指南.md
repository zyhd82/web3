# 01 - MetaMask 测试网配置、领水与日常排错指南

> 适用版本：**新版多链 MetaMask 浏览器插件**（支持 EVM、Tron、Stellar 等多链及 EIP-7702 Smart Account）。

---

## 一、开启测试网络（Sepolia）

新版多链 MetaMask 已将网络管理入口移至右上角菜单（不要点进账户「Owner / 地址」页，那里仅用于复制各链收款地址）：

1. 解锁 MetaMask，停留在**主界面**。
2. 点击**右上角菜单图标**（`☰` 三条横线或 `⋮` 三个点）→ 选择 **「网络」（Networks）**。
3. 拉到页面最底部，打开 **「显示测试网络」（Show test networks）** 开关。
4. 回到主界面，在「代币」标签下方的 **网络筛选下拉框** 中选择 **Sepolia**，即可查看 Sepolia 资产。

> **安全建议**：开发测试建议在 MetaMask 中新建独立的测试账户（如 `Dev-Testnet`），与主网大额资产彻底隔离。

---

## 二、添加其他测试网或本地 Anvil 节点

### 方式 1：通过 ChainList 一键添加（推荐用于公共测试网）
1. 访问 https://chainlist.org/
2. 勾选搜索框旁的 **「Include Testnets」**。
3. 搜索目标测试网（如 `Sepolia`、`Base Sepolia`、`Arbitrum Sepolia`）。
4. 点击 **Connect Wallet** → **Add to MetaMask** → 在弹窗点 **Approve**。

### 方式 2：手动添加自定义网络（适用于本地 Anvil 或替换高速 RPC）
路径：`右上角菜单 → 网络 → 添加自定义网络`

| 字段 | Sepolia（替换自带慢 RPC） | 本地 Anvil 节点（Foundry 本地联调） |
| :--- | :--- | :--- |
| **网络名称** | `Sepolia` | `Anvil Local` |
| **默认 RPC URL** | 自己的 Alchemy/Infura RPC，或 `https://ethereum-sepolia-rpc.publicnode.com` | `http://127.0.0.1:8545` |
| **链 ID (Chain ID)** | `11155111` | `31337` |
| **货币符号** | `SepoliaETH` | `ETH` |
| **区块浏览器 URL** | `https://sepolia.etherscan.io` | 留空 |

---

## 三、Sepolia 水龙头接水（领取测试 ETH）

1. **复制地址**：所有 EVM 链（Ethereum、Base、Arbitrum、Sepolia 等）共用同一个 `0x...` 地址，在主界面顶部直接点击复制。
2. **推荐水龙头**（按门槛从低到高）：
   - **Google Cloud Web3 Faucet（首选，免主网余额）**
     - 地址：https://cloud.google.com/application/web3/faucet/ethereum/sepolia
     - 登录 Google 账号 → 粘贴 `0x...` 地址 → 点击领取 **0.05 Sepolia ETH**，通常 15 秒 ~ 1 分钟到账。
   - **Sepolia PoW Faucet（大额救急，免主网余额）**
     - 地址：https://sepolia-faucet.pk910.de/
     - 浏览器挂机跑算力挖测试币，适合部署大型合约需要较多测试币时使用。
   - **Alchemy / Chainlink Faucet（备选）**
     - Alchemy：https://www.alchemy.com/faucets/ethereum-sepolia
     - Chainlink：https://faucets.chain.link/sepolia
     - 注：此类水龙头部分时段要求钱包在以太坊主网持有 ≥ `0.001 ETH`。
3. **确认到账**：
   - 在 MetaMask 主页切到 `Sepolia` 查看余额；
   - 或访问 `https://sepolia.etherscan.io/address/<你的地址>` 核对链上交易记录。

---

## 四、导入自定义 ERC20 代币（新版 UI 路径）

合约部署或领奖后，MetaMask 默认不会自动展示自定义测试代币，需手动导入：

1. 回到 MetaMask **主界面**（不要点进单个代币详情页）。
2. 在「代币」标签下，点击 **`网络：Sepolia ∨` 同一行最右侧的三个竖点 `⋮`**。
3. 点击 **「⚙ 管理代币」** → 点击底部的 **「添加自定义代币」**。
4. 确认网络为 `Sepolia`，粘贴代币合约地址（符号和精度 `18` 会自动识别）→ 确认导入即可：
   - **MetaNode 奖励币**：`0x04Da25523fa9846aB147AD30A91eA8Edeeda9FD0`
   - **TST 测试质押币**：`0xeaDDBA1F7d2562dbD1e115441c17eb678ff0B1a6`

---

## 五、常见卡顿与「待处理」交易排错

### 问题 1：交易一直显示「已提交交易 / 待处理」
1. **先去 Etherscan 核对链上真相**：打开 `https://sepolia.etherscan.io/address/<你的地址>`。
   - **链上真的有 `Pending` 交易**：在 MetaMask 底部「活动」中找到该交易，点击 **「加速」（Speed up）** 提高一点 Gas 覆盖打包。
   - **链上没有 `Pending`（或早已确认）**：说明是 MetaMask 本地缓存卡死的僵尸记录，按下面步骤清理缓存即可。
2. **清理本地活动与 Nonce 缓存（新版路径）**：
   - `右上角菜单 ☰ → 设置（Settings）→ 开发者工具（Developer tools）→ 删除活动和 Nonce 数据（Delete activity and nonce data）`
   - 注：此操作**仅清除当前网络的本地交易历史和 Nonce 缓存，不会影响钱包资产或私钥**。本地重启 `anvil` 后报 `Nonce too high` 也用同一方法解决。
3. **终端快速核对链上 Nonce（Foundry `cast`）**：
   ```powershell
   cast nonce <你的地址> --rpc-url sepolia
   cast nonce <你的地址> --block pending --rpc-url sepolia
   ```
   两个值一致说明链上没有卡单；`pending` 比 `latest` 大 1 说明该 Nonce 确实卡在内存池中。

### 问题 2：MetaMask 侧边栏点「设置」无响应
1. 关闭侧边栏（点击右上角 `×`）后重新打开。
2. 若仍无响应，在浏览器地址栏打开 `chrome://extensions/`（Edge 为 `edge://extensions/`），将 **MetaMask 开关关闭再打开** 以重启扩展进程。
3. **重启插件后，务必按 `F5` 刷新 DApp 前端页面**，否则旧页面中挂载的 `walletClient` 句柄已失效，发起交易会一直卡在 `Processing...`。
