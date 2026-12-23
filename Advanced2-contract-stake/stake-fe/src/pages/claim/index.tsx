'use client'
import { motion } from 'framer-motion';
import { useStakeContract } from '../../hooks/useContract';
import useRewards from '../../hooks/useRewards';
import { usePoolContext } from '../../context/PoolContext';
import { PoolSelector } from '../../components/PoolSelector';
import { useCallback, useState } from 'react';
import { useAccount, useWalletClient } from 'wagmi';
import { ConnectButton } from '@rainbow-me/rainbowkit';
import { viemClients } from '../../utils/viem';
import { defaultChainId } from '../../utils/wagmi';
import { toast } from 'react-toastify';
import { FiGift, FiInfo, FiTrendingUp, FiClock, FiZap, FiPlusCircle, FiRefreshCw } from 'react-icons/fi';
import { cn } from '../../utils/cn';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { formatDisplayAmount } from '../../utils';

const Claim = () => {
  const stakeContract = useStakeContract();
  const { isConnected } = useAccount();
  const { selectedPool, contractStatus } = usePoolContext();
  const { rewardsData, canClaim, loading, refresh, addMetaNodeToWallet, metaNodeAddress } =
    useRewards();
  const [claimLoading, setClaimLoading] = useState(false);
  const { data: walletClient } = useWalletClient();

  const activePid = selectedPool?.pid ?? 0;
  const tokenSymbol = selectedPool?.symbol ?? 'ETH';
  const claimPaused = contractStatus.paused || contractStatus.claimPaused;

  const handleClaim = useCallback(async () => {
    if (!stakeContract || !walletClient || !selectedPool) return;

    if (claimPaused) {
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
  }, [stakeContract, walletClient, selectedPool, claimPaused, activePid, refresh]);

  const handleAddToken = useCallback(async () => {
    const added = await addMetaNodeToWallet();
    if (added) {
      toast.success('MetaNode added to wallet!');
    }
  }, [addMetaNodeToWallet]);

  return (
    <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="text-center mb-8"
      >
        <div className="inline-block mb-4">
          <motion.div
            animate={{ scale: [1, 1.1, 1] }}
            transition={{ duration: 2, repeat: Infinity }}
            className="w-20 h-20 rounded-full border-2 border-green-500/20 flex items-center justify-center shadow-xl"
            style={{ boxShadow: '0 0 40px 0 rgba(34,197,94,0.15)' }}
          >
            <FiGift className="w-10 h-10 text-green-500" />
          </motion.div>
        </div>
        <h1 className="text-4xl font-bold bg-gradient-to-r from-green-400 to-green-600 bg-clip-text text-transparent mb-3">
          Claim Rewards
        </h1>
        <p className="text-gray-400 text-xl">
          Claim your MetaNode rewards from Pool #{activePid} ({tokenSymbol})
        </p>
      </motion.div>

      <PoolSelector showPauseBanner="claim" />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Reward Stats Card */}
        <Card className="p-6 sm:p-8 bg-gradient-to-br from-gray-800/80 to-gray-900/80 shadow-2xl border-green-500/20 border-[1.5px] rounded-2xl">
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-2xl font-bold text-green-400">Reward Statistics</h2>
              <button
                type="button"
                onClick={() => refresh()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 text-xs text-gray-400 hover:text-green-400 transition-colors disabled:opacity-50"
              >
                <FiRefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
                <span>Refresh</span>
              </button>
            </div>

            {/* Pending Rewards */}
            <div className="bg-green-500/10 border border-green-500/20 rounded-xl p-6">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center space-x-3">
                  <FiGift className="w-6 h-6 text-green-400 flex-shrink-0" />
                  <span className="text-gray-300 font-medium">Pending Rewards</span>
                </div>
                <span className="text-2xl font-bold text-green-400 break-words text-right">
                  {formatDisplayAmount(rewardsData.pendingReward, 4)}{' '}
                  <span className="whitespace-nowrap">MetaNode</span>
                </span>
              </div>
            </div>

            {/* Staked Amount */}
            <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-6">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center space-x-3">
                  <FiTrendingUp className="w-6 h-6 text-blue-400 flex-shrink-0" />
                  <span className="text-gray-300 font-medium">
                    Staked Amount ({tokenSymbol})
                  </span>
                </div>
                <span className="text-2xl font-bold text-blue-400 break-words text-right">
                  {formatDisplayAmount(rewardsData.stakedAmount, 4)}{' '}
                  <span className="whitespace-nowrap">{tokenSymbol}</span>
                </span>
              </div>
            </div>

            {/* Last Update */}
            <div className="bg-purple-500/10 border border-purple-500/20 rounded-xl p-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  <FiClock className="w-6 h-6 text-purple-400" />
                  <span className="text-gray-300 font-medium">Last Update</span>
                </div>
                <span className="text-sm font-medium text-purple-400">
                  {rewardsData.lastUpdate > 0
                    ? new Date(rewardsData.lastUpdate).toLocaleTimeString()
                    : 'Never'}
                </span>
              </div>
            </div>

            {metaNodeAddress && isConnected && (
              <button
                type="button"
                onClick={handleAddToken}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-gray-700 hover:border-green-500/50 text-sm text-gray-300 hover:text-green-400 transition-colors"
              >
                <FiPlusCircle className="w-4 h-4" />
                <span>Add MetaNode Token to MetaMask</span>
              </button>
            )}
          </div>
        </Card>

        {/* Claim Action Card */}
        <Card className="p-6 sm:p-8 bg-gradient-to-br from-gray-800/80 to-gray-900/80 shadow-2xl border-green-500/20 border-[1.5px] rounded-2xl">
          <div className="space-y-6">
            <h2 className="text-2xl font-bold text-green-400 mb-6">Claim Rewards</h2>

            {/* Info Section */}
            <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-6">
              <div className="flex items-start space-x-3">
                <FiInfo className="w-5 h-5 text-blue-400 mt-0.5 flex-shrink-0" />
                <div className="text-sm text-blue-300">
                  <p className="font-medium mb-2">How claiming works:</p>
                  <ul className="space-y-1 text-xs">
                    <li>• Rewards accumulate continuously every block while you stake</li>
                    <li>• Rewards are tracked independently per staking pool</li>
                    <li>• Claimed rewards are sent directly to your wallet</li>
                    <li>• Claiming does not affect your staked principal</li>
                  </ul>
                </div>
              </div>
            </div>

            {/* Claim Status */}
            <div
              className={cn(
                'rounded-xl p-6 border',
                canClaim && !claimPaused
                  ? 'bg-green-500/10 border-green-500/20'
                  : 'bg-gray-500/10 border-gray-500/20'
              )}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  <FiZap
                    className={cn(
                      'w-5 h-5',
                      canClaim && !claimPaused ? 'text-green-400' : 'text-gray-400'
                    )}
                  />
                  <span
                    className={cn(
                      'font-medium',
                      canClaim && !claimPaused ? 'text-green-400' : 'text-gray-400'
                    )}
                  >
                    {claimPaused
                      ? 'Claiming Paused'
                      : canClaim
                        ? 'Ready to Claim'
                        : 'No Rewards Available'}
                  </span>
                </div>
                <div
                  className={cn(
                    'w-3 h-3 rounded-full',
                    canClaim && !claimPaused ? 'bg-green-400' : 'bg-gray-400'
                  )}
                />
              </div>
            </div>

            {/* Claim Button */}
            <div className="pt-4">
              {!isConnected ? (
                <div className="flex justify-center">
                  <div className="glow">
                    <ConnectButton />
                  </div>
                </div>
              ) : (
                <Button
                  onClick={handleClaim}
                  disabled={claimLoading || !canClaim || !selectedPool || claimPaused}
                  loading={claimLoading}
                  fullWidth
                  className="py-4 text-lg bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700"
                >
                  <FiGift className="w-6 h-6" />
                  <span>
                    {claimLoading
                      ? 'Processing...'
                      : claimPaused
                        ? 'Claim Paused'
                        : canClaim
                          ? 'Claim Rewards'
                          : 'No Rewards'}
                  </span>
                </Button>
              )}
            </div>

            {/* Additional Info */}
            {!canClaim && isConnected && !claimPaused && (
              <div className="text-center text-gray-400 text-sm">
                <p>Start staking {tokenSymbol} to earn MetaNode rewards!</p>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
};

export default Claim;
