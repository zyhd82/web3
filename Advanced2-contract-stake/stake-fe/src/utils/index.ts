export const Pid = 0;
export const DEFAULT_PID = 0;

/** 以太坊 / Sepolia 平均出块时间（秒） */
export const SECONDS_PER_BLOCK = 12;

/** 将区块数换算为易读时间描述（如 "20 blocks (~4 min)"） */
export function formatLockBlocks(blocks: bigint): string {
  const numBlocks = Number(blocks);
  if (!Number.isFinite(numBlocks) || numBlocks <= 0) {
    return '0 blocks';
  }
  const totalSeconds = numBlocks * SECONDS_PER_BLOCK;
  if (totalSeconds < 60) {
    return `${numBlocks} blocks (~${totalSeconds}s)`;
  }
  const totalMinutes = Math.round(totalSeconds / 60);
  if (totalMinutes < 60) {
    return `${numBlocks} blocks (~${totalMinutes} min)`;
  }
  const hours = (totalMinutes / 60).toFixed(1);
  return `${numBlocks} blocks (~${hours} hr)`;
}

/** 格式化小数字符串，保留指定精度（避免超大数 NaN） */
export function formatDisplayAmount(value: string, fractionDigits = 4): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0.0000';
  return num.toFixed(fractionDigits);
}
