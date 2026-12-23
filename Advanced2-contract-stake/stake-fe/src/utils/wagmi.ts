import { getDefaultConfig } from '@rainbow-me/rainbowkit';
import { http } from 'viem';
import { sepolia } from 'wagmi/chains';
import { SepoliaRpcUrl, WalletConnectProjectId } from './env';

export const config = getDefaultConfig({
  appName: 'Meta Node Stake',
  projectId: WalletConnectProjectId,
  chains: [sepolia],
  transports: {
    [sepolia.id]: http(SepoliaRpcUrl),
  },
  ssr: true,
});

export const defaultChainId: number = sepolia.id;
