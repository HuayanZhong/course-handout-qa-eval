import type { NextConfig } from "next";

import { createSecurityHeaderRules } from "./src/server/security-headers";

// 页面与 Route Handlers（BFF）随 Electron 在本机 Node 运行时运行、不单独部署；
// 不配置 output: "export"（非静态导出）。
// 安全基线：CSP 唯一权威在 Electron 主进程（apps/desktop/src/main/index.ts）；此处只补非 CSP 安全响应头。
const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return createSecurityHeaderRules();
  },
};

export default nextConfig;
