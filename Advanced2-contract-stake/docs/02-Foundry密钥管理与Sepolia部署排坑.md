# 02 - Foundry 密钥管理、工具链更新与 Sepolia 部署排坑

本文记录使用 Foundry 向 Sepolia 部署 UUPS 可升级合约过程中最实用的命令、Windows 踩坑点，以及 2026 年以太坊新升级（EIP-7702、Glamsterdam / EIP-8037）带来的部署问题与根治方案。

---

## 一、Foundry 加密 Keystore 管理

本项目部署不使用 `.env` 明文私钥，而是使用 Foundry 加密 Keystore（账户别名 `deployer`）。

### 1. 不编译秒测 Keystore 密码（推荐）
直接跑 `npm run deploy:sepolia` 试密码每次都要重新编译几十个合约，用下面命令可在 1 秒内验证密码并核对地址（不暴露私钥）：

```powershell
cast wallet address --account deployer
```

- 输对密码：直接输出对应 `0x...` 地址（顺便核对是否为领水地址）。
- 输错密码：立即报错 `incorrect password`。
- **注意**：终端输密码时不会显示星号（盲打完回车即可），注意排查 **中文输入法** 与 **Caps Lock**。

### 2. 查看已有账户 / 忘记密码重导覆盖
```powershell
# 查看本地已导入的 keystore 列表
cast wallet list

# 从 MetaMask 重新导出测试私钥并覆盖导入新密码
cast wallet import deployer --interactive --force
```

---

## 二、Windows 下更新 Foundry 工具链

### 1. PowerShell 里敲 `foundryup` 没输出直接退出
Windows 下旧版 `foundryup` 依赖 bash 环境，在 PowerShell 直接执行容易静默退出。直接在 PowerShell 中通过 Git Bash 调用即可：

```powershell
& "C:\Program Files\Git\bin\bash.exe" -lc "foundryup"
forge --version
```

### 2. `foundryup --update` 报 `HTTP 404 Not Found`
旧版 `foundryup 0.0.8` 自更新拼接 Windows 下载地址时漏掉了 `.exe` 后缀（请求无后缀的 `foundryup_win32_amd64`）。

- **不影响**已通过 `foundryup` 更新好的 `forge / cast / anvil`。
- 如需升级 `foundryup` 本体，直接用官方安装脚本覆盖安装即可（不要走 `--update`）：
  ```bash
  # 在 Git Bash 中运行
  curl -L https://foundry.paradigm.xyz | bash
  ```

---

## 三、Sepolia 部署两大实战坑与根治方案

### 坑 1：EIP-7702 委托账户并发发交易被拒
**报错信息**：
```text
Error: Failed to send transaction after 4 attempts Err(server returned an error response: error code -32000: in-flight transaction limit reached for delegated accounts)
Context:
- server returned an error response: error code -32000: gapped-nonce tx from delegated accounts
```

**原因分析**：
- 新版 MetaMask 开启 Smart Account 后，EOA 地址会在链上被设置为 EIP-7702 委托账户（在 Etherscan 上可见 `Delegated to: 0x63c0c19a...`）。
- 节点内存池规则规定：被委托账户**同一时间最多只能有 1 笔在途（in-flight）交易**。
- `forge script --broadcast` 默认将脚本内多笔交易并发发出，第 1 笔刚进入 mempool，第 2~4 笔立即触发限流和跳 Nonce 错误。

**解决方案**：
- 给所有多笔交易的广播脚本加上 **`--slow`** 参数，强制改为**串行发送**（发一笔 → 等上链确认 → 再发下一笔）。
- 本项目已在 `stake-contract/package.json` 的 `deploy:sepolia`、`upgrade:sepolia`、`addpool:sepolia` 中统一内置 `--slow`。

---

### 坑 2：Sepolia Glamsterdam（EIP-8037）导致部署 Out of Gas
**报错现象**：
- 部署交易上链后失败 `❌ [Failed]`，实际消耗 Gas 100% 吃满估算的 `gasLimit`（例如 `1229377 / 1229377`）。

**原因分析**：
- Sepolia 激活 **Glamsterdam 升级（EIP-8037：State Creation Gas Cost Increase）** 后，新合约部署的字节码存储费从约 `200 gas/byte` 大幅涨至约 `1,530 gas/byte`。
- 旧版 Foundry（如 `1.8.1`）仍按旧 EVM 规则估算 Gas，给出的 `gasLimit` 远远低于链上实际所需，导致直接 Out of Gas 回滚。
- 若同时关闭了编译器优化（`optimizer = false`），大合约（如 24KB 的 `MetaNodeStake`）字节码极庞大，不仅部署成本激增，还容易逼近单笔交易 Gas 限制（EIP-7825）。

**解决方案**：
1. **升级 Foundry 至支持新 Gas 模型的版本**（已验证 `forge 1.11.0` 可精准估算 Sepolia Glamsterdam Gas）。
2. **在 `stake-contract/foundry.toml` 中开启编译器优化**：
   ```toml
   solc_version = "0.8.22"
   optimizer = true
   optimizer_runs = 200
   evm_version = "shanghai"
   ```
3. **重跑失败后的部署时传 `--start-fresh`**：
   若上次失败遗留了未完成的 `broadcast/.../run-latest.json`，新版 Foundry 会拒绝直接覆盖并提示选择续传或重来：
   - 第 1 笔成功、后续未发：加 `--broadcast --resume --slow` 续传；
   - 第 1 笔已在链上 revert 失败：加 `--start-fresh` 归档旧记录并全新部署：
     ```powershell
     npm run deploy:sepolia -- --start-fresh
     ```

---

### 补充说明：`--verify` 阶段的 `solidity-files-cache.json` 报错日志
执行带 `--force --verify` 的部署命令时，验证阶段可能打印：
```text
ERROR foundry_compilers::cache: error=".../cache/solidity-files-cache.json": 系统找不到指定的文件。
```
**属于良性噪音日志，无需处理**：`--force` 跳过并清理了缓存文件，Foundry 验证器读缓存失败后会自动回退从 `out/` 重建验证输入并完成提交；只要后续输出显示 `Details: Pass - Verified` 与 `All (3) contracts were verified!` 即验证成功。

---

## 四、Sepolia 部署与添加资金池标准命令

在 `stake-contract/` 目录下按顺序执行：

```powershell
# 1. 部署 MetaNodeToken + MetaNodeStake (UUPS Proxy) + 注资 1000 万奖励 + 自动验证源码
npm run deploy:sepolia

# 2. 设置刚输出的 MetaNodeStake Proxy 地址
$env:STAKE_PROXY="0xbAC133968c5b18e912D8cFB0a544E86aA9eE0f0A"

# 3. 第 1 次运行：添加 ETH 质押池（pid = 0，合约要求首池必须为 ETH）
npm run addpool:sepolia

# 4. 第 2 次运行（可选）：自动部署 TestERC20 (TST) 并添加 ERC20 质押池（pid = 1）
npm run addpool:sepolia
```

部署结果会自动写入 `stake-contract/deployments/11155111.json`，交易明细归档在 `stake-contract/broadcast/`。
