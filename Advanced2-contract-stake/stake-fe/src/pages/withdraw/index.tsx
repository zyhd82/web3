'use client'
import { motion } from 'framer-motion';
import { useStakeContract } from '../../hooks/useContract';
import { usePoolContext } from '../../context/PoolContext';
import { PoolSelector } from '../../components/PoolSelector';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAccount, useWalletClient } from 'wagmi';
import { formatUnits, parseUnits } from 'viem';
import { ConnectButton } from '@rainbow-me/rainbowkit';
import { viemClients } from '../../utils/viem';
import { defaultChainId } from '../../utils/wagmi';
import { toast } from 'react-toastify';
import { FiArrowUp, FiClock, FiInfo } from 'react-icons/fi';
import { cn } from '../../utils/cn';
import { formatDisplayAmount, formatLockBlocks } from '../../utils';

export type UserStakeData = {
  staked: string;
  stakedRaw: bigint;
  withdrawPending: string;
  withdrawable: string;
  withdrawableRaw: bigint;
};

const InitData: UserStakeData = {
  staked: '0',
  stakedRaw: BigInt(0),
  withdrawable: '0',
  withdrawableRaw: BigInt(0),
  withdrawPending: '0',
};

const Withdraw = () => {
  const stakeContract = useStakeContract();
  const { address, isConnected } = useAccount();
  const { selectedPool, contractStatus, refreshPools } = usePoolContext();
  const [amount, setAmount] = useState('');
  const [unstakeLoading, setUnstakeLoading] = useState(false);
  const [withdrawLoading, setWithdrawLoading] = useState(false);
  const { data: walletClient } = useWalletClient();
  const [userData, setUserData] = useState<UserStakeData>(InitData);

  const activePid = selectedPool?.pid ?? 0;
  const tokenSymbol = selectedPool?.symbol ?? 'ETH';
  const tokenDecimals = selectedPool?.decimals ?? 18;
  const lockDescription = selectedPool
    ? formatLockBlocks(selectedPool.unstakeLockedBlocks)
    : 'N/A';

  const withdrawDisabledByAdmin = contractStatus.paused || contractStatus.withdrawPaused;

  const isWithdrawable = useMemo(
    () => userData.withdrawableRaw > BigInt(0) && isConnected && !withdrawDisabledByAdmin,
    [userData.withdrawableRaw, isConnected, withdrawDisabledByAdmin]
  );

  const getUserData = useCallback(async () => {
    if (!stakeContract || !address || !selectedPool) {
      setUserData(InitData);
      return;
    }

    try {
      const [stakedRaw, withdrawAmounts] = await Promise.all([
        stakeContract.read.stakingBalance([BigInt(activePid), address]) as Promise<bigint>,
        stakeContract.read.withdrawAmount([BigInt(activePid), address]) as Promise<[bigint, bigint]>,
      ]);

      const [requestAmount, pendingWithdrawAmount] = withdrawAmounts;
      const lockedRaw =
        requestAmount > pendingWithdrawAmount
          ? requestAmount - pendingWithdrawAmount
          : BigInt(0);

      setUserData({
        staked: formatUnits(stakedRaw, tokenDecimals),
        stakedRaw,
        withdrawPending: formatUnits(lockedRaw, tokenDecimals),
        withdrawable: formatUnits(pendingWithdrawAmount, tokenDecimals),
        withdrawableRaw: pendingWithdrawAmount,
      });
    } catch (error) {
      console.error('Failed to load withdraw data:', error);
    }
  }, [stakeContract, address, selectedPool, activePid, tokenDecimals]);

  useEffect(() => {
    if (stakeContract && address && selectedPool) {
      getUserData();
    } else {
      setUserData(InitData);
    }
  }, [address, stakeContract, selectedPool, getUserData]);

  // 定期刷新解锁状态（每 15 秒）
  useEffect(() => {
    if (!stakeContract || !address || !selectedPool) return;
    const timer = setInterval(() => {
      getUserData();
    }, 15000);
    return () => clearInterval(timer);
  }, [stakeContract, address, selectedPool, getUserData]);

  const handleUnStake = useCallback(async () => {
    if (!stakeContract || !walletClient || !selectedPool) return;

    if (withdrawDisabledByAdmin) {
      toast.error('Unstaking is currently paused');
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

    if (amountWei > userData.stakedRaw) {
      toast.error('Amount cannot be greater than staked amount');
      return;
    }

    try {
      setUnstakeLoading(true);
      const tx = await stakeContract.write.unstake([BigInt(activePid), amountWei]);
      const publicClient = viemClients(walletClient.chain?.id ?? defaultChainId);
      const res = await publicClient.waitForTransactionReceipt({ hash: tx, timeout: 120_000 });
      if (res.status === 'success') {
        toast.success('Unstake request submitted!');
        setAmount('');
        await Promise.all([getUserData(), refreshPools()]);
        return;
      }
      toast.error('Unstake failed!');
    } catch (error) {
      toast.error('Transaction failed. Please try again.');
      console.error(error, 'unstake-error');
    } finally {
      setUnstakeLoading(false);
    }
  }, [
    stakeContract,
    walletClient,
    selectedPool,
    withdrawDisabledByAdmin,
    amount,
    tokenDecimals,
    userData.stakedRaw,
    activePid,
    getUserData,
    refreshPools,
  ]);

  const handleWithdraw = useCallback(async () => {
    if (!stakeContract || !walletClient || !selectedPool) return;

    if (withdrawDisabledByAdmin) {
      toast.error('Withdrawals are currently paused');
      return;
    }

    try {
      setWithdrawLoading(true);
      const tx = await stakeContract.write.withdraw([BigInt(activePid)]);
      const publicClient = viemClients(walletClient.chain?.id ?? defaultChainId);
      const res = await publicClient.waitForTransactionReceipt({ hash: tx, timeout: 120_000 });
      if (res.status === 'success') {
        toast.success(`Withdrew unlocked ${tokenSymbol} successfully!`);
        await Promise.all([getUserData(), refreshPools()]);
        return;
      }
      toast.error('Withdraw failed!');
    } catch (error) {
      toast.error('Transaction failed. Please try again.');
      console.error(error, 'withdraw-error');
    } finally {
      setWithdrawLoading(false);
    }
  }, [
    stakeContract,
    walletClient,
    selectedPool,
    withdrawDisabledByAdmin,
    activePid,
    tokenSymbol,
    getUserData,
    refreshPools,
  ]);

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (/^\d*(\.\d*)?$/.test(val)) {
      setAmount(val);
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="text-center mb-8"
      >
        <h1 className="text-4xl font-bold bg-gradient-to-r from-primary-400 to-primary-600 bg-clip-text text-transparent mb-3">
          Withdraw
        </h1>
        <p className="text-gray-400 text-lg">
          Unstake and withdraw your {tokenSymbol} from Pool #{activePid}
        </p>
      </motion.div>

      <PoolSelector showPauseBanner="withdraw" />

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.1 }}
        className="card"
      >
        {/* Stats Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          <StatCard
            label="Staked Amount"
            value={`${formatDisplayAmount(userData.staked, 4)} ${tokenSymbol}`}
          />
          <StatCard
            label="Available to Withdraw"
            value={`${formatDisplayAmount(userData.withdrawable, 4)} ${tokenSymbol}`}
          />
          <StatCard
            label="Locked Pending"
            value={`${formatDisplayAmount(userData.withdrawPending, 4)} ${tokenSymbol}`}
          />
        </div>

        {/* Unstake Section */}
        <div className="space-y-6">
          <h2 className="text-xl font-semibold text-gray-900">Unstake</h2>
          <div className="space-y-2">
            <label className="block text-sm font-medium text-gray-700">
              Amount to Unstake
            </label>
            <div className="relative">
              <input
                type="number"
                value={amount}
                onChange={handleAmountChange}
                placeholder="0.0"
                className={cn(
                  'input-field pr-16 text-gray-900',
                  'focus:ring-primary-500 focus:border-primary-500'
                )}
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 text-sm font-medium">
                {tokenSymbol}
              </span>
            </div>
          </div>

          <div className="pt-4">
            {!isConnected ? (
              <div className="flex justify-center">
                <ConnectButton />
              </div>
            ) : (
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={handleUnStake}
                disabled={unstakeLoading || !amount || !selectedPool || withdrawDisabledByAdmin}
                className={cn(
                  'btn-primary w-full flex items-center justify-center space-x-2',
                  (unstakeLoading || !amount || !selectedPool || withdrawDisabledByAdmin) &&
                    'opacity-70 cursor-not-allowed'
                )}
              >
                {unstakeLoading ? (
                  <>
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Processing...</span>
                  </>
                ) : (
                  <>
                    <FiArrowUp className="w-5 h-5" />
                    <span>
                      {withdrawDisabledByAdmin ? 'Unstake Paused' : `Unstake ${tokenSymbol}`}
                    </span>
                  </>
                )}
              </motion.button>
            )}
          </div>
        </div>

        {/* Withdraw Section */}
        <div className="mt-12 space-y-6">
          <h2 className="text-xl font-semibold text-gray-900">Withdraw</h2>

          <div className="bg-primary-50 rounded-lg p-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="text-sm text-gray-600">Ready to Withdraw</div>
                <div className="text-2xl font-semibold text-primary-600">
                  {formatDisplayAmount(userData.withdrawable, 4)} {tokenSymbol}
                </div>
              </div>
              <div className="flex items-center text-sm text-gray-500">
                <FiClock className="mr-1.5 flex-shrink-0" />
                <span>Lock period: {lockDescription}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center text-sm text-gray-500">
            <FiInfo className="mr-1.5 flex-shrink-0" />
            <span>
              After unstaking, principal stops earning rewards immediately and becomes withdrawable after{' '}
              {lockDescription}.
            </span>
          </div>

          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={handleWithdraw}
            disabled={!isWithdrawable || withdrawLoading}
            className={cn(
              'btn-primary w-full flex items-center justify-center space-x-2',
              (!isWithdrawable || withdrawLoading) && 'opacity-70 cursor-not-allowed'
            )}
          >
            {withdrawLoading ? (
              <>
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span>Processing...</span>
              </>
            ) : (
              <>
                <FiArrowUp className="w-5 h-5" />
                <span>
                  {withdrawDisabledByAdmin ? 'Withdraw Paused' : `Withdraw ${tokenSymbol}`}
                </span>
              </>
            )}
          </motion.button>
        </div>
      </motion.div>
    </div>
  );
};

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-gray-50 rounded-lg p-4">
      <div className="text-sm text-gray-600 mb-1">{label}</div>
      <div className="text-2xl font-semibold text-primary-600 break-words">{value}</div>
    </div>
  );
}

export default Withdraw;
