import type { NextConfig } from "next";

// 页面与 Route Handlers（BFF）随 Electron 在本机 Node 运行时运行、不单独部署；
// 不配置 output: "export"（非静态导出）。
const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
};

export default nextConfig;
