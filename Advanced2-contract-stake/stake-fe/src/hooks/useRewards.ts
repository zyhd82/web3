import { useCallback, useEffect, useState } from 'react';
import { useAccount } from 'wagmi';
import { formatUnits } from 'viem';
import { useStakeContract } from './useContract';
import { usePoolContext } from '../context/PoolContext';
import { addMetaNodeToMetaMask } from '../utils/metamask';
import { retryWithDelay } from '../utils/retry';

export type RewardsData = {
  pendingReward: string;
  pendingRewardRaw: bigint;
  stakedAmount: string;
  stakedAmountRaw: bigint;
  lastUpdate: number;
};

const EMPTY_REWARDS: RewardsData = {
  pendingReward: '0',
  pendingRewardRaw: BigInt(0),
  stakedAmount: '0',
  stakedAmountRaw: BigInt(0),
  lastUpdate: 0,
};

const useRewards = (pidOverride?: number) => {
  const stakeContract = useStakeContract();
  const { address, isConnected } = useAccount();
  const { selectedPid, selectedPool, pools, metaNodeAddress, refreshPools } = usePoolContext();

  const activePid = pidOverride ?? selectedPid;
  const activePool =
    pidOverride !== undefined
      ? pools.find((p) => p.pid === pidOverride) ?? null
      : selectedPool;
  const tokenDecimals = activePool?.decimals ?? 18;

  const [rewardsData, setRewardsData] = useState<RewardsData>(EMPTY_REWARDS);
  const [loading, setLoading] = useState(false);

  const fetchRewardsData = useCallback(async () => {
    if (!stakeContract || !address || !isConnected || !activePool) {
      setRewardsData(EMPTY_REWARDS);
      return;
    }

    try {
      setLoading(true);

      // 调用只读函数 pendingMetaNode(pid, user) 获取实时待领奖励（含尚未结算区块的累计值）
      const [pendingRewardRaw, stakedAmountRaw] = await Promise.all([
        retryWithDelay(
          () =>
            stakeContract.read.pendingMetaNode([
              BigInt(activePid),
              address,
            ]) as Promise<bigint>
        ),
        retryWithDelay(
          () =>
            stakeContract.read.stakingBalance([
              BigInt(activePid),
              address,
            ]) as Promise<bigint>
        ),
      ]);

      setRewardsData({
        pendingReward: formatUnits(pendingRewardRaw || BigInt(0), 18),
        pendingRewardRaw: pendingRewardRaw || BigInt(0),
        stakedAmount: formatUnits(stakedAmountRaw || BigInt(0), tokenDecimals),
        stakedAmountRaw: stakedAmountRaw || BigInt(0),
        lastUpdate: Date.now(),
      });
    } catch (error) {
      console.error('Failed to fetch rewards data:', error);
      setRewardsData({
        ...EMPTY_REWARDS,
        lastUpdate: Date.now(),
      });
    } finally {
      setLoading(false);
    }
  }, [stakeContract, address, isConnected, activePid, activePool, tokenDecimals]);

  // 初始加载以及切换池子时刷新
  useEffect(() => {
    if (isConnected && address && activePool) {
      fetchRewardsData();
    } else {
      setRewardsData(EMPTY_REWARDS);
    }
  }, [isConnected, address, activePool, fetchRewardsData]);

  // 定期刷新数据（每 15 秒，贴近以太坊约 12 秒出块周期）
  useEffect(() => {
    if (!isConnected || !address || !activePool) return;

    const interval = setInterval(() => {
      fetchRewardsData();
    }, 15000);

    return () => clearInterval(interval);
  }, [isConnected, address, activePool, fetchRewardsData]);

  // 手动刷新（同步刷新用户数据与池子 TVL）
  const refresh = useCallback(async () => {
    await Promise.all([fetchRewardsData(), refreshPools()]);
  }, [fetchRewardsData, refreshPools]);

  // 添加 MetaNode 代币到 MetaMask
  const addMetaNodeToWallet = useCallback(async () => {
    if (!metaNodeAddress) {
      console.error('MetaNode 地址未获取到');
      return false;
    }

    try {
      return await addMetaNodeToMetaMask(metaNodeAddress);
    } catch (error) {
      console.error('添加 MetaNode 到钱包失败:', error);
      return false;
    }
  }, [metaNodeAddress]);

  return {
    rewardsData,
    loading,
    poolInfo: activePool,
    metaNodeAddress,
    refresh,
    addMetaNodeToWallet,
    canClaim: rewardsData.pendingRewardRaw > BigInt(0),
  };
};

export default useRewards;
