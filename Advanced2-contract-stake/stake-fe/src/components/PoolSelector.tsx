'use client'
import React from 'react';
import { formatUnits } from 'viem';
import { FiAlertTriangle, FiLayers, FiRefreshCw } from 'react-icons/fi';
import { usePoolContext } from '../context/PoolContext';
import { cn } from '../utils/cn';
import { formatDisplayAmount, formatLockBlocks } from '../utils';

interface PoolSelectorProps {
  className?: string;
  showPauseBanner?: 'all' | 'withdraw' | 'claim';
}

export const PoolSelector: React.FC<PoolSelectorProps> = ({
  className,
  showPauseBanner = 'all',
}) => {
  const { pools, selectedPid, setSelectedPid, contractStatus, loading, error, refreshPools } =
    usePoolContext();

  const pauseMessages: string[] = [];
  if (contractStatus.paused) {
    pauseMessages.push('Contract is globally paused. All stake, unstake, withdraw and claim operations are temporarily disabled.');
  } else {
    if ((showPauseBanner === 'all' || showPauseBanner === 'withdraw') && contractStatus.withdrawPaused) {
      pauseMessages.push('Withdrawals & unstaking are currently paused by admin.');
    }
    if ((showPauseBanner === 'all' || showPauseBanner === 'claim') && contractStatus.claimPaused) {
      pauseMessages.push('Reward claiming is currently paused by admin.');
    }
  }

  return (
    <div className={cn('space-y-4 mb-8', className)}>
      {pauseMessages.length > 0 && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3 flex items-start gap-3 text-amber-300 text-sm">
          <FiAlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5 text-amber-400" />
          <div className="space-y-1">
            {pauseMessages.map((msg) => (
              <p key={msg}>{msg}</p>
            ))}
          </div>
        </div>
      )}

      <div className="bg-gray-800/60 border border-gray-700/60 rounded-2xl p-4 sm:p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 text-gray-300 font-medium">
            <FiLayers className="w-4 h-4 text-primary-400" />
            <span>Staking Pools ({pools.length})</span>
          </div>
          <button
            type="button"
            onClick={() => refreshPools()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 text-xs text-gray-400 hover:text-primary-400 transition-colors disabled:opacity-50"
          >
            <FiRefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
            <span>Refresh</span>
          </button>
        </div>

        {error && (
          <div className="text-sm text-red-400 py-2">{error}</div>
        )}

        {!error && loading && pools.length === 0 && (
          <div className="text-sm text-gray-400 py-3">Loading staking pools from chain...</div>
        )}

        {!error && !loading && pools.length === 0 && (
          <div className="text-sm text-gray-400 py-3">
            No staking pools have been added to this contract yet.
          </div>
        )}

        {pools.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {pools.map((pool) => {
              const active = pool.pid === selectedPid;
              const tvl = formatDisplayAmount(formatUnits(pool.stTokenAmount, pool.decimals), 4);
              return (
                <button
                  key={pool.pid}
                  type="button"
                  onClick={() => setSelectedPid(pool.pid)}
                  className={cn(
                    'text-left rounded-xl p-3.5 border transition-all duration-200',
                    active
                      ? 'bg-primary-500/15 border-primary-400/70 shadow-lg shadow-primary-500/10'
                      : 'bg-gray-900/50 border-gray-700/50 hover:border-gray-600'
                  )}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-semibold text-white">
                      Pool #{pool.pid} · {pool.symbol}
                    </span>
                    <span
                      className={cn(
                        'text-xs px-2 py-0.5 rounded-full font-medium',
                        pool.isEthPool
                          ? 'bg-blue-500/20 text-blue-300'
                          : 'bg-purple-500/20 text-purple-300'
                      )}
                    >
                      {pool.isEthPool ? 'Native' : 'ERC20'} · {pool.sharePercent.toFixed(1)}%
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-gray-400">
                    <span>TVL: {tvl} {pool.symbol}</span>
                    <span>Lock: {formatLockBlocks(pool.unstakeLockedBlocks)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default PoolSelector;
