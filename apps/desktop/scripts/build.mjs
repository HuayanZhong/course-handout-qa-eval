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
// - 解析工作单元入口单独打包为 ESM（worker-entry.mjs，含 pdfjs-dist / mammoth / officeparser），
//   供 Electron `utilityProcess.fork` 加载；不依赖 asar 内 node_modules 解析。
await Promise.all([
  build({ ...shared, entryPoints: ["src/main/index.ts"], outfile: "dist/main/index.js" }),
  build({ ...shared, entryPoints: ["src/preload/index.ts"], outfile: "dist/preload/index.js" }),
  build({
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node26",
    sourcemap: true,
    logLevel: "info",
    entryPoints: ["src/main/parse/worker-entry.ts"],
    outfile: "dist/main/parse/worker-entry.mjs",
    banner: {
      js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
    },
  }),
]);
