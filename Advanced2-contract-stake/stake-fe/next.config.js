/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  eslint: {
    // 仓库未安装 eslint 主包（仅含 eslint-config-next），避免 next build 因缺 eslint 报错
    ignoreDuringBuilds: true,
  },
};

module.exports = nextConfig;
