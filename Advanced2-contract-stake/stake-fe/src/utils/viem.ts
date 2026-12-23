import { sepolia } from 'viem/chains';
import { PublicClient, createPublicClient, http } from 'viem';
import { SepoliaRpcUrl } from './env';

const clients: Record<number, PublicClient> = {
  [sepolia.id]: createPublicClient({
    chain: sepolia,
    transport: http(SepoliaRpcUrl),
  }),
};

export const viemClients = (chainId: number): PublicClient => {
  return clients[chainId] ?? clients[sepolia.id];
};
