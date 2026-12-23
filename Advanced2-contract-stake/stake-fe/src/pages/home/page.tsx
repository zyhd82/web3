'use client'
import { motion } from 'framer-motion';
import { useStakeContract, useTokenContract } from '../../hooks/useContract';
import useRewards from '../../hooks/useRewards';
import { usePoolContext } from '../../context/PoolContext';
import { PoolSelector } from '../../components/PoolSelector';
import { useMemo, useState } from 'react';
import { useAccount, useWalletClient, useBalance } from 'wagmi';
import { formatUnits, parseUnits } from 'viem';
import type { Address } from 'viem';
import { ConnectButton } from '@rainbow-me/rainbowkit';
import { toast } from 'react-toastify';
import { viemClients } from '../../utils/viem';
import { defaultChainId } from '../../utils/wagmi';
import { FiArrowDown, FiInfo, FiZap, FiTrendingUp, FiGift } from 'react-icons/fi';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Card } from '../../components/ui/Card';
import { StakeContractAddress } from '../../utils/env';
import { formatDisplayAmount } from '../../utils';

const Home = () => {
  const stakeContract = useStakeContract();
  const { address, isConnected } = useAccount();
  const { selectedPool, contractStatus } = usePoolContext();
  const { rewardsData, canClaim, refresh } = useRewards();
  const [amount, setAmount] = useState('');
  const [loading, setLoading] = useState(false);
  const [claimLoading, setClaimLoading] = useState(false);
  const { data: walletClient } = useWalletClient();

  const isEthPool = selectedPool ? selectedPool.isEthPool : true;
  const tokenSymbol = selectedPool?.symbol ?? 'ETH';
  const tokenDecimals = selectedPool?.decimals ?? 18;
  const activePid = selectedPool?.pid ?? 0;

  const tokenContract = useTokenContract(
    selectedPool && !selectedPool.isEthPool ? selectedPool.stTokenAddress : undefined
  );

  const { data: balance, refetch: refetchBalance } = useBalance({
    address,
    token: isEthPool ? undefined : (selectedPool?.stTokenAddress as Address | undefined),
    query: {
      enabled: isConnected && !!selectedPool && (isEthPool || !!selectedPool.stTokenAddress),
      refetchInterval: 10000,
      refetchIntervalInBackground: false,
    },
  });

  const poolTvlFormatted = useMemo(() => {
    if (!selectedPool) return '0.0000';
    return formatDisplayAmount(
      formatUnits(selectedPool.stTokenAmount, selectedPool.decimals),
      4
    );
  }, [selectedPool]);

  const minDepositFormatted = useMemo(() => {
    if (!selectedPool) return '0';
    return formatUnits(selectedPool.minDepositAmount, selectedPool.decimals);
  }, [selectedPool]);

  const handleStake = async () => {
    if (!stakeContract || !walletClient || !selectedPool || !address) return;

    if (contractStatus.paused) {
      toast.error('Contract is currently paused');
      return;
    }

    if (!amount.trim()) {
      toast.error('Please enter a valid amount');
      return;
    }

    let amountWei: bigint;
    try {
      amountWei = parseUnits(amount, tokenDecimals);
    } catch {
      toast.error('Invalid number format');
      return;
    }

    if (amountWei <= BigInt(0)) {
      toast.error('Please enter an amount greater than 0');
      return;
    }

    if (amountWei < selectedPool.minDepositAmount) {
      toast.error(`Minimum stake amount is ${minDepositFormatted} ${tokenSymbol}`);
      return;
    }

    if (!balance || amountWei > balance.value) {
      toast.error('Amount cannot be greater than current balance');
      return;
    }

    try {
      setLoading(true);

      const publicClient = viemClients(walletClient.chain?.id ?? defaultChainId);

      if (isEthPool) {
        const tx = await stakeContract.write.depositETH([], { value: amountWei });
        const res = await publicClient.waitForTransactionReceipt({ hash: tx, timeout: 120_000 });
        if (res.status === 'success') {
          toast.success(`Staked ${amount} ${tokenSymbol} successfully!`);
          setAmount('');
          refetchBalance?.();
          await refresh();
          return;
        }
        toast.error('Stake failed!');
      } else {
        if (!tokenContract) {
          toast.error('Token contract not ready');
          return;
        }

        // 先检查 allowance，避免已有足够授权时重复弹出 approve 交易
        const currentAllowance = (await tokenContract.read.allowance([
          address,
          StakeContractAddress,
        ])) as bigint;

        if (currentAllowance < amountWei) {
          toast.info(`Approving ${tokenSymbol} spending...`);
          const approveTx = await tokenContract.write.approve([
            StakeContractAddress,
            amountWei,
          ]);
          const approveRes = await publicClient.waitForTransactionReceipt({ hash: approveTx, timeout: 120_000 });
          if (approveRes.status !== 'success') {
            toast.error('Token approval failed!');
            return;
          }
        }

        const depositTx = await stakeContract.write.deposit([
          BigInt(activePid),
          amountWei,
        ]);
        const res = await publicClient.waitForTransactionReceipt({ hash: depositTx, timeout: 120_000 });
        if (res.status === 'success') {
          toast.success(`Staked ${amount} ${tokenSymbol} successfully!`);
          setAmount('');
          refetchBalance?.();
          await refresh();
          return;
        }
        toast.error('Stake failed!');
      }
    } catch (error) {
      toast.error('Transaction failed. Please try again.');
      console.error(error, 'stake-error');
    } finally {
      setLoading(false);
    }
  };

  const handleClaim = async () => {
    if (!stakeContract || !walletClient || !selectedPool) return;

    if (contractStatus.paused || contractStatus.claimPaused) {
      toast.error('Claiming is currently paused');
      return;
    }

    try {
      setClaimLoading(true);
      const tx = await stakeContract.write.claim([BigInt(activePid)]);
      const publicClient = viemClients(walletClient.chain?.id ?? defaultChainId);
      const res = await publicClient.waitForTransactionReceipt({ hash: tx, timeout: 120_000 });

      if (res.status === 'success') {
        toast.success('Claim successful!');
        await refresh();
        return;
      }
      toast.error('Claim failed!');
    } catch (error) {
      toast.error('Transaction failed. Please try again.');
      console.error(error, 'claim-error');
    } finally {
      setClaimLoading(false);
    }
  };

  const stakeDisabled =
    loading || !amount || !selectedPool || contractStatus.paused;
  const claimDisabled =
    claimLoading || !canClaim || !selectedPool || contractStatus.paused || contractStatus.claimPaused;

  return (
    <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="text-center mb-6"
      >
        <div className="inline-block mb-2">
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ duration: 20, repeat: Infinity, ease: 'linear' }}
            className="w-24 h-24 rounded-full border-2 border-primary-500/20 flex items-center justify-center shadow-xl"
            style={{ boxShadow: '0 0 60px 0 rgba(14,165,233,0.15)' }}
          >
            <FiZap className="w-12 h-12 text-primary-500" />
          </motion.div>
        </div>
        <h1 className="text-4xl font-bold bg-gradient-to-r from-primary-400 to-primary-600 bg-clip-text text-transparent mb-2">
          MetaNode Stake
        </h1>
        <p className="text-gray-400 text-xl">
          Stake ETH or ERC20 tokens to earn MetaNode rewards
        </p>
      </motion.div>

      <div className="max-w-6xl mx-auto">
        <PoolSelector showPauseBanner="all" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 max-w-6xl mx-auto">
        {/* Stake Card */}
        <Card className="min-h-[420px] p-4 sm:p-8 md:p-12 bg-gradient-to-br from-gray-800/80 to-gray-900/80 shadow-2xl border-primary-500/20 border-[1.5px] rounded-2xl sm:rounded-3xl">
          <div className="space-y-8 sm:space-y-10">
            {/* User Staked Amount Display */}
            <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-8 p-4 sm:p-8 bg-gray-800/70 rounded-xl sm:rounded-2xl border border-gray-700/50 group-hover:border-primary-500/50 transition-colors duration-300 shadow-lg">
              <div className="flex-shrink-0 flex items-center justify-center w-14 h-14 sm:w-20 sm:h-20 bg-primary-500/10 rounded-full">
                <FiTrendingUp className="w-8 h-8 sm:w-10 sm:h-10 text-primary-400" />
              </div>
              <div className="flex flex-col justify-center flex-1 min-w-0 items-center sm:items-start">
                <span className="text-gray-400 text-base sm:text-lg mb-1">
                  Your Staked Amount (Pool #{activePid})
                </span>
                <span className="text-3xl sm:text-5xl font-bold bg-gradient-to-r from-primary-400 to-primary-600 bg-clip-text text-transparent leading-tight break-words">
                  {formatDisplayAmount(rewardsData.stakedAmount, 4)}{' '}
                  <span className="whitespace-nowrap">{tokenSymbol}</span>
                </span>
                <span className="text-xs sm:text-sm text-gray-400 mt-2">
                  Pool TVL: {poolTvlFormatted} {tokenSymbol} · Min Deposit: {minDepositFormatted} {tokenSymbol}
                </span>
              </div>
            </div>

            {/* Input Field */}
            <div className="space-y-4 sm:space-y-6">
              <Input
                label={`Amount to Stake (${tokenSymbol})`}
                type="number"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.0"
                rightElement={<span className="text-gray-400 font-medium">{tokenSymbol}</span>}
                helperText={
                  balance
                    ? `Available: ${formatDisplayAmount(balance.formatted, 4)} ${tokenSymbol}`
                    : undefined
                }
                className="text-lg sm:text-xl py-3 sm:py-5"
              />
            </div>

            {/* Stake Button */}
            <div className="pt-2 sm:pt-4">
              {!isConnected ? (
                <div className="flex justify-center">
                  <div className="glow">
                    <ConnectButton />
                  </div>
                </div>
              ) : (
                <Button
                  onClick={handleStake}
                  disabled={stakeDisabled}
                  loading={loading}
                  fullWidth
                  className="py-3 sm:py-5 text-lg sm:text-xl"
                >
                  <FiArrowDown className="w-6 h-6 sm:w-7 sm:h-7" />
                  <span>
                    {contractStatus.paused
                      ? 'Staking Paused'
                      : `Stake ${tokenSymbol}`}
                  </span>
                </Button>
              )}
            </div>
          </div>
        </Card>

        {/* Claim Card */}
        <Card className="min-h-[420px] p-4 sm:p-8 md:p-12 bg-gradient-to-br from-gray-800/80 to-gray-900/80 shadow-2xl border-primary-500/20 border-[1.5px] rounded-2xl sm:rounded-3xl">
          <div className="space-y-8 sm:space-y-10">
            {/* Pending Reward Display */}
            <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-8 p-4 sm:p-8 bg-gray-800/70 rounded-xl sm:rounded-2xl border border-gray-700/50 group-hover:border-primary-500/50 transition-colors duration-300 shadow-lg">
              <div className="flex-shrink-0 flex items-center justify-center w-14 h-14 sm:w-20 sm:h-20 bg-green-500/10 rounded-full">
                <FiGift className="w-8 h-8 sm:w-10 sm:h-10 text-green-400" />
              </div>
              <div className="flex flex-col justify-center flex-1 min-w-0 items-center sm:items-start">
                <span className="text-gray-400 text-base sm:text-lg mb-1">
                  Pending Rewards (Pool #{activePid})
                </span>
                <span className="text-3xl sm:text-5xl font-bold bg-gradient-to-r from-green-400 to-green-600 bg-clip-text text-transparent leading-tight break-words">
                  {formatDisplayAmount(rewardsData.pendingReward, 4)}{' '}
                  <span className="whitespace-nowrap">MetaNode</span>
                </span>
              </div>
            </div>

            {/* Info Section */}
            <div className="space-y-4 sm:space-y-6">
              <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-4 sm:p-6">
                <div className="flex items-start space-x-3">
                  <FiInfo className="w-5 h-5 text-blue-400 mt-0.5 flex-shrink-0" />
                  <div className="text-sm text-blue-300">
                    <p className="font-medium mb-1">How rewards work:</p>
                    <ul className="space-y-1 text-xs">
                      <li>• Rewards accumulate per block based on your share of the pool</li>
                      <li>• ERC20 pools automatically request approval before staking</li>
                      <li>• You can claim MetaNode rewards anytime without unstaking</li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>

            {/* Claim Button */}
            <div className="pt-2 sm:pt-4">
              {!isConnected ? (
                <div className="flex justify-center">
                  <div className="glow">
                    <ConnectButton />
                  </div>
                </div>
              ) : (
                <Button
                  onClick={handleClaim}
                  disabled={claimDisabled}
                  loading={claimLoading}
                  fullWidth
                  className="py-3 sm:py-5 text-lg sm:text-xl bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700"
                >
                  <FiGift className="w-6 h-6 sm:w-7 sm:h-7" />
                  <span>
                    {contractStatus.paused || contractStatus.claimPaused
                      ? 'Claim Paused'
                      : 'Claim Rewards'}
                  </span>
                </Button>
              )}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};

export default Home;
