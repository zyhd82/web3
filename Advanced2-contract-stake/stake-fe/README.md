# MetaNode Stake Frontend

基于 Next.js 15 + RainbowKit + wagmi + viem + TailwindCSS 构建的 MetaNode Stake 多池质押 DApp 前端，支持 ETH 池（`pid = 0`）及任意 ERC20 质押池（`pid >= 1`）。

## 环境配置

```bash
cp .env.example .env
```

按需填写 `.env`（`.env` 已被 `.gitignore` 忽略，请勿提交真实密钥）：

- `NEXT_PUBLIC_STAKE_ADDRESS`：`MetaNodeStake` UUPS 代理地址（见 `../stake-contract/deployments/11155111.json`）
- `NEXT_PUBLIC_SEPOLIA_RPC_URL`：Sepolia RPC 节点地址（不填默认使用公共节点 `https://ethereum-sepolia-rpc.publicnode.com`）
- `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID`：WalletConnect Cloud Project ID

## 安装与运行

```bash
npm install --legacy-peer-deps
npm run dev          # 启动本地开发服务 http://localhost:3000
npm run typecheck    # TypeScript 类型检查
npm run build        # 生产环境构建
```

## 同步合约 ABI

合约重新编译后（`stake-contract` 下执行 `forge build`），可从 `stake-contract/out/MetaNodeStake.sol/MetaNodeStake.json` 导出最新 ABI 到 `src/assets/abis/stake.ts`。

## 更多文档

- 完整产品与合约 PRD：[../MetaNodeStake-PRD.md](../MetaNodeStake-PRD.md)
- 前端需求与业务逻辑：[./需求文档与核心业务逻辑.md](./需求文档与核心业务逻辑.md)
