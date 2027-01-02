import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { buildCmapPdf } from "./fixtures/documents.ts";

let tempRoot: string | null = null;

afterEach(async () => {
  if (tempRoot !== null) {
    await fs.promises.rm(tempRoot, { recursive: true, force: true });
    tempRoot = null;
  }
});

describe("Electron utilityProcess compatibility", () => {
  it('parses predefined CMap PDF when process.type is "utility" and process.versions.electron is set', async () => {
    tempRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), "handout-electron-utility-"));
    const sourcePath = path.join(tempRoot, "cmap.pdf");
    const tmpDir = path.join(tempRoot, "tmp");
    fs.writeFileSync(sourcePath, buildCmapPdf(["中文预定义CMap测试段落。"]));

    const proc = process as unknown as { type?: string };
    const versions = process.versions as unknown as { electron?: string };
    const hadType = Object.hasOwn(proc, "type");
    const previousType = proc.type;
    const hadElectron = Object.hasOwn(versions, "electron");
    const previousElectron = versions.electron;
    // 模拟 Electron utilityProcess 环境：pdfjs 会据 process.type 误判 isNodeJS=false。
    proc.type = "utility";
    versions.electron = "45.8.2";
    try {
      const { parseDocumentToExtracted } = await import("../src/main/parse/parse-document.ts");
      const output = await parseDocumentToExtracted({
        filePath: sourcePath,
        format: "pdf",
        tmpDir,
      });
      expect(output.pagesWithoutText).toEqual([]);
      expect(output.document.blocks.map((block) => block.text)).toEqual([
        "中文预定义CMap测试段落。",
      ]);
      // shim 在 pdfjs 求值前移除了 utility 进程的 process.type，使 pdfjs 走 Node 路径。
      expect(proc.type).toBeUndefined();
    } finally {
      if (hadType) {
        proc.type = previousType;
      } else {
        delete proc.type;
      }
      if (hadElectron) {
        versions.electron = previousElectron;
      } else {
        delete versions.electron;
      }
    }
  }, 20_000);
});
