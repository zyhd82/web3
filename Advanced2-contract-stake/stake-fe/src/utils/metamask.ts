// 添加token到MetaMask
export async function addTokenToMetaMask(tokenData: {
  address: string;
  symbol: string;
  decimals: number;
  image?: string;
}) {
  try {
    // 检查是否在浏览器环境且有ethereum对象
    if (typeof window === 'undefined' || !window.ethereum) {
      throw new Error('MetaMask未安装或未连接');
    }

    const options: {
      address: string;
      symbol: string;
      decimals: number;
      image?: string;
    } = {
      address: tokenData.address,
      symbol: tokenData.symbol,
      decimals: tokenData.decimals,
    };

    if (tokenData.image) {
      options.image = tokenData.image;
    }

    // 请求添加token（仅在存在有效 logo URL 时传递 image，避免新版 MetaMask 校验空字符串失败）
    const wasAdded = await window.ethereum.request({
      method: 'wallet_watchAsset',
      params: {
        type: 'ERC20',
        options,
      },
    });

    if (wasAdded) {
      console.log(`${tokenData.symbol} 添加成功!`);
      return true;
    } else {
      console.log('用户取消了添加');
      return false;
    }
  } catch (error) {
    console.error('添加token失败:', error);
    throw error;
  }
}

// 添加MetaNode代币到MetaMask
export async function addMetaNodeToMetaMask(metaNodeAddress: string) {
  return addTokenToMetaMask({
    address: metaNodeAddress,
    symbol: 'MetaNode',
    decimals: 18,
  });
} 