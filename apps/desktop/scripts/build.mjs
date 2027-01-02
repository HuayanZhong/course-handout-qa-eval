import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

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

// pdfjs 预定义 CMap / 标准字体资源（用于中文等 CJK 预定义 CMap 字体 PDF，需随 dist / asar 分发）。
const PDFJS_STATIC_ASSETS = ["cmaps", "standard_fonts"];

function resolvePdfjsAssetsDir() {
  const require = createRequire(import.meta.url);
  return path.dirname(require.resolve("pdfjs-dist/package.json"));
}

async function copyPdfjsAssets() {
  const pdfjsRoot = resolvePdfjsAssetsDir();
  const targetRoot = path.resolve("dist/main/parse");
  await fs.promises.mkdir(targetRoot, { recursive: true });
  for (const asset of PDFJS_STATIC_ASSETS) {
    await fs.promises.cp(path.join(pdfjsRoot, asset), path.join(targetRoot, asset), {
      recursive: true,
      force: true,
    });
  }
}

// 主进程与 preload 分别打包为单文件 CJS：
// - preload 在 sandbox 下运行，不能 require 任意 node_modules，故把 @handout/contracts 内联打包；
// - electron 保持 external，由 Electron 运行时提供。
// - 解析工作单元入口单独打包为 ESM（worker-entry.mjs，含 pdfjs-dist / mammoth / officeparser），
//   供 Electron `utilityProcess.fork` 加载；不依赖 asar 内 node_modules 解析。
// - worker ESM 无 __dirname，构建时注入（pdf-parser 用其定位随包分发的 cmaps / standard_fonts）。
await Promise.all([
  build({ ...shared, entryPoints: ["src/main/index.ts"], outfile: "dist/main/index.js" }),
  build({ ...shared, entryPoints: ["src/preload/index.ts"], outfile: "dist/preload/index.js" }),
  build({
    ...shared,
    format: "esm",
    entryPoints: ["src/main/parse/worker-entry.ts"],
    outfile: "dist/main/parse/worker-entry.mjs",
    banner: {
      js: [
        "import { createRequire as __createRequire } from 'node:module';",
        "import { fileURLToPath as __handoutFileURLToPath } from 'node:url';",
        "import { dirname as __handoutDirname } from 'node:path';",
        "const require = __createRequire(import.meta.url);",
        "const __dirname = __handoutDirname(__handoutFileURLToPath(import.meta.url));",
      ].join(" "),
    },
  }),
]);

await copyPdfjsAssets();
