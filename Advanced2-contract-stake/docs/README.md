# MetaNodeStake 实战教程与排坑指南

本目录整理了 MetaNodeStake 项目从 **MetaMask 测试网配置与领水 → Foundry 合约部署与排坑 → 前端联调与验收** 的完整实战手册，可直接作为后续复习或团队上手教程使用。

---

## 目录导航

| 序号 | 文档 | 核心内容 |
| :---: | :--- | :--- |
| 01 | [01-MetaMask测试网与领水指南.md](./01-MetaMask测试网与领水指南.md) | 新版多链 MetaMask 开启 Sepolia、添加自定义/本地网络、水龙头领水、导入自定义代币、交易卡死与插件卡顿排错 |
| 02 | [02-Foundry密钥管理与Sepolia部署排坑.md](./02-Foundry密钥管理与Sepolia部署排坑.md) | Keystore 密码验证与重导、Windows 更新 Foundry、EIP-7702 委托账户限流（`--slow`）、Sepolia Glamsterdam（EIP-8037）Out of Gas 排坑、部署与添加双池子标准流程 |
| 03 | [03-前端配置同步与端到端联调清单.md](./03-前端配置同步与端到端联调清单.md) | 前端同步 Proxy 地址、ETH 池 + ERC20 池完整人工验收清单、联调中发现并修复的 3 个前端体验问题 |

### 关联根目录文档
- **测试覆盖率与 65 项用例清单**：[../测试覆盖率与用例说明.md](../测试覆盖率与用例说明.md)
- **Hardhat → Foundry 迁移记录**：[../Foundry迁移记录.md](../Foundry迁移记录.md)
- **合约与业务设计文档**：[../MetaNodeStake-PRD.md](../MetaNodeStake-PRD.md)、[../MetaNodeStake合约解析.md](../MetaNodeStake合约解析.md)、[../质押时间段节点说明.md](../质押时间段节点说明.md)

---

## 端到端操作路线图

```text
1. MetaMask 开启 Sepolia 并领水（教程 01）
        │
        ▼
2. 验证 Foundry keystore 密码 & 确认 forge 为最新版（教程 02）
        │
        ▼
3. 部署合约（npm run deploy:sepolia）并添加 ETH / ERC20 资金池（教程 02）
        │
        ▼
4. 同步最新 Proxy 地址到 stake-fe/.env 并启动前端（教程 03）
        │
        ▼
5. 按验收清单完成双池子 Stake / Claim / Unstake / Withdraw 实测（教程 03）
        │
        ▼
6. 运行 npm run coverage & npm run test 完成自动化测试与覆盖率验收（../测试覆盖率与用例说明.md）
```

---

## 当前 Sepolia 环境速查表（2026-12-23）

| 项目 | 地址 / 参数 |
| :--- | :--- |
| **网络** | Ethereum Sepolia（Chain ID: `11155111`） |
| **MetaNodeStake (UUPS Proxy)** | `0xbAC133968c5b18e912D8cFB0a544E86aA9eE0f0A` |
| **MetaNodeStake (Implementation)** | `0x2a9837b1E5982309fD7935Fcd10b6ef54C295905` |
| **MetaNodeToken（奖励币）** | `0x04Da25523fa9846aB147AD30A91eA8Edeeda9FD0` |
| **TestERC20 / TST（测试质押币）** | `0xeaDDBA1F7d2562dbD1e115441c17eb678ff0B1a6` |
| **Pool #0（ETH 池）** | 权重 `500`（50%），最小质押 `100 wei`，解锁锁定期 `20` 区块（约 4 分钟） |
| **Pool #1（TST 池）** | 权重 `500`（50%），最小质押 `1 TST`，解锁锁定期 `20` 区块（约 4 分钟） |
