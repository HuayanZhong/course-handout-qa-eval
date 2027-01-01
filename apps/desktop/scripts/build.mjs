import { build } from "esbuild";

const shared = {
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node26",
  external: ["electron"],
  sourcemap: true,
  logLevel: "info",
};

// 主进程与 preload 分别打包为单文件 CJS：
// - preload 在 sandbox 下运行，不能 require 任意 node_modules，故把 @handout/contracts 内联打包；
// - electron 保持 external，由 Electron 运行时提供。
await Promise.all([
  build({ ...shared, entryPoints: ["src/main/index.ts"], outfile: "dist/main/index.js" }),
  build({ ...shared, entryPoints: ["src/preload/index.ts"], outfile: "dist/preload/index.js" }),
]);
