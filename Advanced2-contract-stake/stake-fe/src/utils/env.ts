import { Address, zeroAddress } from 'viem';

export const StakeContractAddress: Address =
  (process.env.NEXT_PUBLIC_STAKE_ADDRESS as Address) || zeroAddress;

export const SepoliaRpcUrl: string =
  process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com';

export const WalletConnectProjectId: string =
  process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || 'e3242412afd6123ce1dda1de23a8c016';
