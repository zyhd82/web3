# MetaNode Stake Contract（Foundry）

> 本项目已于 2026-11 从 Hardhat 2 迁移到 Foundry。迁移过程中的问题与解决方案见 [../Foundry迁移记录.md](../Foundry迁移记录.md)。
> 旧的 Hardhat 文件归档在 [hardhat-legacy/](hardhat-legacy/)，仅供对照，确认无用后可删除。

## 目录结构

```
contracts/            合约源码（MetaNode.sol / MetaNodeStake.sol / TestERC20.sol）
test/                 Foundry 测试（MetaNodeStake.t.sol，mocks/MetaNodeStakeV2.sol 用于升级测试）
script/               部署与运维脚本（Deploy.s.sol / AddPool.s.sol / Upgrade.s.sol）
lib/                  依赖：forge-std、OZ contracts v5.3.0、OZ contracts-upgradeable v5.3.0、openzeppelin-foundry-upgrades v0.4.4
deployments/          部署脚本输出的地址记录（<chainId>.json）
foundry.toml          Foundry 配置
.env.example          环境变量模板
```

## 环境准备

1. 安装 Foundry：`foundryup`（验证于 forge 1.8.1）
2. 安装 Node（仅用于 OZ 升级安全校验）：`npm install`
3. `cp .env.example .env`，按需填写。**Windows 必须设置 `OPENZEPPELIN_BASH_PATH`，且路径要加双引号。**

> `lib/` 是用 `forge install --no-git` 安装的（项目不是 git 仓库）。如果之后 `git init`，建议改为 submodule 管理：
> `forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts@v5.3.0 OpenZeppelin/openzeppelin-contracts-upgradeable@v5.3.0 OpenZeppelin/openzeppelin-foundry-upgrades`

## 编译

```bash
forge build
```

## 测试

```bash
forge test --force          # 全量（含 OZ 升级安全校验，需 --force 避免旧 build-info 干扰）
forge test --no-match-contract UpgradeSafety   # 只跑单元测试，秒级
forge test -vvv --match-test test_Withdraw     # 单个用例 + 调用栈
forge coverage --no-match-contract UpgradeSafety --report summary
forge test --gas-report --no-match-contract UpgradeSafety
```

也可以用 `npm run test`、`npm run test:fast`、`npm run coverage`、`npm run gas`。

## 部署

### 本地（Anvil）

```bash
anvil                                   # 终端 1
npm run deploy:anvil                    # 终端 2：部署 MetaNodeToken + MetaNodeStake(UUPS) 并注资
STAKE_PROXY=<proxy> forge script script/AddPool.s.sol --rpc-url anvil --broadcast \
  --private-key 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80   # 第一次跑加 ETH 池，第二次加 ERC20 池
```

Anvil 与 Hardhat Network 使用同一套助记词，本地部署出来的地址和以前 `npx hardhat node` 时一致（如 token `0x5FbDB...0aa3`）。

### Sepolia

```bash
# 一次性：把部署私钥导入加密 keystore（替代 .env 里的明文 PRIVATE_KEY）
cast wallet import deployer --interactive

# .env 中填写 SEPOLIA_RPC_URL、ETHERSCAN_API_KEY，以及可选的 START_BLOCK / END_BLOCK / METANODE_PER_BLOCK / METANODE_TOKEN
npm run deploy:sepolia                       # 部署 + 自动在 Etherscan 验证
STAKE_PROXY=<proxy> npm run addpool:sepolia  # 添加资金池
STAKE_PROXY=<proxy> npm run upgrade:sepolia  # 将已有代理无损升级到最新实现合约 + 自动验证
```

部署结果写入 `deployments/<chainId>.json`，完整交易记录在 `broadcast/`。

## 原 Hardhat 脚本对照

| Hardhat | Foundry |
| --- | --- |
| `npx hardhat compile` | `forge build` |
| `npx hardhat test` | `forge test --force` |
| `npx hardhat node` | `anvil` |
| `scripts/deploy.js`、`scripts/MetaNodeStake.js`、`ignition/modules/MetaNode.js` | `script/Deploy.s.sol` |
| `scripts/addPool.js`、`scripts/addERC20Pool.js` | `script/AddPool.s.sol` |
| `scripts/checkNonce.js` | `cast nonce <addr> --rpc-url sepolia`；`cast nonce <addr> --block pending --rpc-url sepolia`；`cast balance <addr> --ether --rpc-url sepolia` |
| `scripts/cancelTransaction.js` | `cast send <自己地址> --value 0 --nonce <卡住的nonce> --gas-price 60gwei --account deployer --rpc-url sepolia` |
| `scripts/tokenInteract.js` | `cast call <proxy> "MetaNode()(address)" --rpc-url sepolia` |
| `hardhat verify` | `forge script ... --verify` 或 `forge verify-contract` |
| `hardhat-gas-reporter` / `solidity-coverage` | `forge test --gas-report` / `forge coverage` |
| 前端 ABI | `forge inspect MetaNodeStake abi --json` |

## 升级已部署的代理

已提供开箱即用的升级脚本 [script/Upgrade.s.sol](script/Upgrade.s.sol)，内部通过 `openzeppelin-foundry-upgrades` 调用 `Upgrades.upgradeProxy(proxy, "MetaNodeStake.sol", "", opts)`（以 `MetaNodeStakeLegacy.sol` 为参考做存储布局比对），调用账户需要 `UPGRADE_ROLE`：

```bash
STAKE_PROXY=<proxy> npm run upgrade:sepolia
```

若后续新增独立 V2 合约，需在新实现上加 `/// @custom:oz-upgrades-from MetaNodeStake` 注释，可参考 [test/mocks/MetaNodeStakeV2.sol](test/mocks/MetaNodeStakeV2.sol)。
