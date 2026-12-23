import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Address, zeroAddress } from 'viem';
import { useChainId } from 'wagmi';
import { erc20Abi, useStakeContract } from '../hooks/useContract';
import { DEFAULT_PID } from '../utils';
import { retryWithDelay } from '../utils/retry';
import { viemClients } from '../utils/viem';
import { defaultChainId } from '../utils/wagmi';

export type PoolInfo = {
  pid: number;
  stTokenAddress: Address;
  isEthPool: boolean;
  symbol: string;
  decimals: number;
  poolWeight: bigint;
  lastRewardBlock: bigint;
  accMetaNodePerST: bigint;
  stTokenAmount: bigint;
  minDepositAmount: bigint;
  unstakeLockedBlocks: bigint;
  sharePercent: number;
};

export type ContractStatus = {
  paused: boolean;
  withdrawPaused: boolean;
  claimPaused: boolean;
  startBlock: bigint;
  endBlock: bigint;
  totalPoolWeight: bigint;
};

type RawPoolTuple = [Address, bigint, bigint, bigint, bigint, bigint, bigint];

type PoolContextValue = {
  pools: PoolInfo[];
  selectedPid: number;
  setSelectedPid: (pid: number) => void;
  selectedPool: PoolInfo | null;
  contractStatus: ContractStatus;
  metaNodeAddress: Address | '';
  loading: boolean;
  error: string | null;
  refreshPools: () => Promise<void>;
};

const defaultContractStatus: ContractStatus = {
  paused: false,
  withdrawPaused: false,
  claimPaused: false,
  startBlock: BigInt(0),
  endBlock: BigInt(0),
  totalPoolWeight: BigInt(0),
};

const PoolContext = createContext<PoolContextValue | null>(null);

export const PoolProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const stakeContract = useStakeContract();
  const wagmiChainId = useChainId();
  const chainId = wagmiChainId || defaultChainId;

  const [pools, setPools] = useState<PoolInfo[]>([]);
  const [selectedPid, setSelectedPid] = useState<number>(DEFAULT_PID);
  const [contractStatus, setContractStatus] = useState<ContractStatus>(defaultContractStatus);
  const [metaNodeAddress, setMetaNodeAddress] = useState<Address | ''>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const fetchPools = useCallback(async () => {
    if (!stakeContract) return;

    try {
      setLoading(true);
      setError(null);

      const publicClient = viemClients(chainId);

      const [
        poolLengthRaw,
        totalWeightRaw,
        metaNodeRaw,
        pausedRaw,
        withdrawPausedRaw,
        claimPausedRaw,
        startBlockRaw,
        endBlockRaw,
      ] = await Promise.all([
        retryWithDelay(() => stakeContract.read.poolLength() as Promise<bigint>),
        retryWithDelay(() => stakeContract.read.totalPoolWeight() as Promise<bigint>),
        retryWithDelay(() => stakeContract.read.MetaNode() as Promise<Address>).catch(() => '' as const),
        retryWithDelay(() => stakeContract.read.paused() as Promise<boolean>).catch(() => false),
        retryWithDelay(() => stakeContract.read.withdrawPaused() as Promise<boolean>).catch(() => false),
        retryWithDelay(() => stakeContract.read.claimPaused() as Promise<boolean>).catch(() => false),
        retryWithDelay(() => stakeContract.read.startBlock() as Promise<bigint>).catch(() => BigInt(0)),
        retryWithDelay(() => stakeContract.read.endBlock() as Promise<bigint>).catch(() => BigInt(0)),
      ]);

      setMetaNodeAddress(metaNodeRaw || '');
      setContractStatus({
        paused: Boolean(pausedRaw),
        withdrawPaused: Boolean(withdrawPausedRaw),
        claimPaused: Boolean(claimPausedRaw),
        startBlock: startBlockRaw,
        endBlock: endBlockRaw,
        totalPoolWeight: totalWeightRaw,
      });

      const count = Number(poolLengthRaw);
      if (count === 0) {
        setPools([]);
        return;
      }

      const poolPromises = Array.from({ length: count }, async (_, pid): Promise<PoolInfo> => {
        const raw = await retryWithDelay(
          () => stakeContract.read.pool([BigInt(pid)]) as Promise<RawPoolTuple>
        );
        const stTokenAddress = raw[0];
        const isEthPool =
          !stTokenAddress || stTokenAddress.toLowerCase() === zeroAddress.toLowerCase();

        let symbol = isEthPool ? 'ETH' : `TOKEN#${pid}`;
        let decimals = 18;

        if (!isEthPool) {
          const [tokenSymbol, tokenDecimals] = await Promise.all([
            publicClient
              .readContract({
                address: stTokenAddress,
                abi: erc20Abi,
                functionName: 'symbol',
              })
              .catch(() => `ERC20#${pid}`),
            publicClient
              .readContract({
                address: stTokenAddress,
                abi: erc20Abi,
                functionName: 'decimals',
              })
              .catch(() => 18),
          ]);
          symbol = String(tokenSymbol || `ERC20#${pid}`);
          decimals = Number(tokenDecimals ?? 18);
        }

        const poolWeight = raw[1];
        const sharePercent =
          totalWeightRaw > BigInt(0)
            ? Number((poolWeight * BigInt(10000)) / totalWeightRaw) / 100
            : 0;

        return {
          pid,
          stTokenAddress,
          isEthPool,
          symbol,
          decimals,
          poolWeight,
          lastRewardBlock: raw[2],
          accMetaNodePerST: raw[3],
          stTokenAmount: raw[4],
          minDepositAmount: raw[5],
          unstakeLockedBlocks: raw[6],
          sharePercent,
        };
      });

      const loadedPools = await Promise.all(poolPromises);
      setPools(loadedPools);
      setSelectedPid((prev) => (prev >= loadedPools.length ? DEFAULT_PID : prev));
    } catch (err) {
      console.error('Failed to fetch pools:', err);
      setError('Failed to load staking pools from contract');
    } finally {
      setLoading(false);
    }
  }, [stakeContract, chainId]);

  useEffect(() => {
    fetchPools();
  }, [fetchPools]);

  const selectedPool = useMemo(
    () => pools.find((p) => p.pid === selectedPid) ?? pools[0] ?? null,
    [pools, selectedPid]
  );

  const value = useMemo<PoolContextValue>(
    () => ({
      pools,
      selectedPid,
      setSelectedPid,
      selectedPool,
      contractStatus,
      metaNodeAddress,
      loading,
      error,
      refreshPools: fetchPools,
    }),
    [pools, selectedPid, selectedPool, contractStatus, metaNodeAddress, loading, error, fetchPools]
  );

  return <PoolContext.Provider value={value}>{children}</PoolContext.Provider>;
};

export const usePoolContext = (): PoolContextValue => {
  const ctx = useContext(PoolContext);
  if (!ctx) {
    throw new Error('usePoolContext must be used within PoolProvider');
  }
  return ctx;
};
