# homework02 部署与测试操作步骤

> 配合 [BeggingContract.sol](BeggingContract.sol) 使用，按顺序操作即可完成部署与功能验证。

## 0. 前置说明

- **网络选择：Sepolia**。Goerli 测试网早已被以太坊官方弃用并停止出块，现在几乎申请不到测试币，本指南只走 Sepolia。
- 需要准备：
  - 已安装 MetaMask 浏览器插件，并至少有两个账户（一个当 owner 部署合约，一个当普通捐赠者测试非 owner 场景）。
  - 每个账户在 Sepolia 上有一点测试 ETH（用于支付 gas 和测试捐赠）。

## 1. 准备 MetaMask 环境

1. 打开 MetaMask，右上角网络切换到 **Sepolia 测试网**（如果列表里没有，点击"添加网络" → 搜索 Sepolia 启用即可，新版 MetaMask 默认自带）。
2. 领取测试 ETH，把测试币领到你的 owner 账户和另一个测试账户，各领一点即可（0.05-0.1 ETH 足够测试）：
   - **推荐：Sepolia PoW Faucet**（`sepolia-faucet.pk910.de`）：挖矿式水龙头，不需要注册、不要求主网有余额，贴地址挂几分钟即可领到。
   - 备选：`sepoliafaucet.com`（Alchemy）、Google Cloud Web3 Faucet、Chainlink Faucet（`faucets.chain.link`）。**注意**：部分水龙头（如 Alchemy 这个）要求钱包在以太坊**主网**上先有至少 0.001 ETH 才允许领取，没有主网余额会报错，遇到这种情况换 PoW faucet 或其他不要求主网余额的水龙头即可。
3. 记下两个账户地址，方便后面对照捐赠记录。

## 2. 在 Remix 中编译合约

1. 打开 [remix.ethereum.org](https://remix.ethereum.org)。
2. 在左侧文件浏览器新建文件 `BeggingContract.sol`，把项目里的 [BeggingContract.sol](BeggingContract.sol) 内容粘贴进去。
3. 切到左侧 "Solidity Compiler" 面板：
   - Compiler 版本选择 `0.8.20`（或任意 `^0.8.20` 兼容版本）。
   - 点击 "Compile BeggingContract.sol"，确认没有报错（有黄色警告可以忽略，红色报错需要处理）。

## 3. 部署到 Sepolia

1. 切到左侧 "Deploy & Run Transactions" 面板。
2. **ENVIRONMENT** 下拉框选择 **"Browser Extension"**（新版 Remix 的名称，等价于旧版的 "Injected Provider - MetaMask"；不同 Remix 版本里也可能显示成 "Browser Wallet"，都是同一个东西）。选中后会弹出 MetaMask 让你连接账户，选择要作为 owner 的那个账户并确认连接。
3. 确认面板里 Environment 下方显示的网络是 **Sepolia**，账户地址是你要用作 owner 的地址。
4. **CONTRACT** 下拉框选择 `BeggingContract`。
5. 点击 **Deploy** 按钮，MetaMask 会弹出交易确认窗口，确认 Gas 费后点击"确认"。
6. 等待交易上链（Remix 控制台会显示交易哈希和状态），成功后左下角 "Deployed Contracts" 里会出现 `BEGGINGCONTRACT AT 0x...`，记下这个合约地址。

> 提示：也可以顺手在 Sepolia 区块浏览器（sepolia.etherscan.io）搜索这个合约地址，确认部署交易状态和合约代码。

### 常见问题排查

- **报错 "Gas estimation failed" / "insufficient funds"**：说明当前账户在 Sepolia 上没有测试 ETH，付不起 gas。回到第 1 步领水龙头测试币，等到账后再重新点 Deploy；不要点 "Send Transaction" 强制发送，大概率会失败。
- **点了 Deploy 没反应，界面上看不到任何弹窗**：MetaMask 的确认弹窗有时不会自动跳到前台，容易被当成"没反应"。先点一下浏览器工具栏里的 **MetaMask 狐狸图标**，看是不是有一笔待确认/已确认的交易记录（状态显示"已确认"就说明其实已经部署成功了，只是弹窗没引起注意）。
- **交易已确认，但 Remix 左下角 "Deployed Contracts" 还是显示 0**：这是 Remix 会话状态丢失了部署记录（比如中途关闭过弹窗、刷新过页面），合约其实已经成功部署在链上，需要手动关联回来：
  1. 去 Sepolia Etherscan（`sepolia.etherscan.io`）搜索刚才那笔部署交易的哈希，在 "Transaction Details" 里找到 **"To:"** 一栏，后面标注 "Created" 的地址就是合约地址。
  2. 回到 Remix，确认左侧编辑器里 `BeggingContract.sol` 已经编译过，且 "Deploy & Run Transactions" 面板里 **CONTRACT** 下拉框选中的是 `BeggingContract`。
  3. 在 "Deployed Contracts" 区域点击 **"Add Contract"**（或显示为 "Add a deployed contract"），把合约地址粘贴进 "Contract address" 输入框，点击 **Add**。
  4. 添加成功后就会出现 `BeggingContract` 卡片，展开即可看到所有函数按钮，效果和正常部署完全一样。

## 4. 测试 donate 功能

1. **先确认当前时间在允许捐赠的时间段内**：合约限制只有北京时间 9:00-17:00 才能捐赠。如果当前不在这个时间段，`donate` 会 revert（报 `OutsideDonationTime` 错误），属于正常预期行为，换到允许的时间段再测。
2. 在 Remix "Deployed Contracts" 里展开你部署的合约。
3. 找到顶部的 **VALUE** 输入框（在 Deploy 按钮旁边），输入要捐赠的金额，单位选择 **Ether**，比如填 `0.01`。
4. 点击 `donate` 按钮（橙红色，因为是 payable 函数）。
5. MetaMask 弹出确认，确认这笔交易（当前账户还是 owner 账户，也可以先用 owner 自己测一次）。
6. 交易成功后：
   - 调用 `getDonation`，传入刚才捐赠的地址，确认返回值等于捐赠的 wei 数（0.01 ETH = `10000000000000000` wei）。
   - 或者直接查看 `donations` 这个 public mapping 的自动生成 getter，效果一样。
7. **切换到第二个测试账户**：在 MetaMask 里切换账户为你准备的第二个账户，Remix 会自动同步当前连接账户；重复第 3-6 步，用第二个账户也捐一笔（金额可以和第一次不同，方便后面验证排行榜排序）。

## 5. 测试 getTopDonors 排行榜

1. 至少用 2-3 个不同账户完成过 donate 后，调用 `getTopDonors`（蓝色按钮，view 函数，不花 gas）。
2. 返回结果是两个数组 `topDonors`（地址）和 `topAmounts`（金额），核对是否按捐赠金额从高到低排序，且地址与金额一一对应。

## 6. 测试 withdraw 功能（含权限校验）

1. **先测试非 owner 调用会被拒绝**：把 MetaMask 当前账户切换成非 owner 的测试账户，在 Remix 里调用 `withdraw`，参数填任意大于 0 的 wei 数，应该会 revert（`NotOwner` 错误）。这一步是验证 `onlyOwner` 权限控制生效。
2. **切回 owner 账户**，MetaMask 切换回部署合约时用的那个账户。
3. 调用 `withdraw`，参数填一个小于等于当前合约余额的 wei 数（可以先查一下 Sepolia Etherscan 上合约地址的余额，或者用 Remix 里合约面板的 "Balance" 显示）。
4. 确认 MetaMask 交易后，检查：
   - owner 账户余额增加（减去 gas 费后大致对得上提取金额）。
   - 合约地址余额相应减少。
5. **测试部分提取**：可以再调用一次 `withdraw`，只提取剩余余额的一部分，确认合约不会要求一次性提完，且金额校验正常（提取金额超过余额时应 revert `InsufficientBalance`）。

## 7. 验证事件记录（可选，加分项）

1. 在 Sepolia Etherscan 上打开合约地址，切到 "Events" 标签页。
2. 确认每次 `donate` 都能看到对应的 `Donation` 事件日志（donor 地址 + amount）。
3. 确认每次 `withdraw` 都能看到 `Withdrawal` 事件日志。

## 8. 记录验证结果

建议把以下信息记录下来（可以贴到作业提交材料里）：
- 合约地址（Sepolia）
- 部署交易哈希
- 几笔 donate / withdraw 交易的哈希
- `getTopDonors` 的一次调用截图或返回值
