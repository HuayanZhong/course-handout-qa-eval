/// <reference types="node" />
// 说明：Node 内置（node:fs / node:path / node:url）仅用于本测试文件读取 `src` 做静态扫描；
// 约束「`packages/deterministic/src` 无 npm / Node 内置 import」针对源码目录，由下方断言与 depcruise 共同保证。
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  canonicalJson,
  CHUNK_RULE_VERSIONS,
  chunkHandout,
  codePointLength,
  codePoints,
  compareCodePoints,
  DEFAULT_CHUNKING_PARAMS,
  sliceByCodePoint,
  SPLIT_ALGORITHM_VERSION,
} from "../../src/index.ts";
import { assertChunkInvariants, cloneJson } from "../fixtures/chunk/checks.ts";
import {
  buildChunkFixture,
  cnSentences,
  headingNode,
  paragraphNode,
} from "../fixtures/chunk/builder.ts";

const SRC_DIR = fileURLToPath(new URL("../../src", import.meta.url));

function listSourceFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...listSourceFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      files.push(fullPath);
    }
  }
  return files.toSorted();
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("AC-13 确定性、版本常量与源码静态约束", () => {
  it("默认参数与版本常量与契约同源", () => {
    expect(DEFAULT_CHUNKING_PARAMS).toEqual({ minChars: 600, maxChars: 800, overlapChars: 0 });
    expect(SPLIT_ALGORITHM_VERSION).toBe("split-v1");
    expect(CHUNK_RULE_VERSIONS).toEqual({
      sentenceBoundary: "sentence-v1",
      visibleChar: "visible-v1",
      grapheme: "grapheme-v1",
      oversizeSplit: "oversize-v1",
      chunkId: "chunkid-v1",
    });
  });

  it("码点工具单份实现：码点计数 / 切片 / 比较", () => {
    const text = "甲😀é乙";
    expect(codePointLength(text)).toBe(5);
    expect(codePoints(text)).toHaveLength(5);
    expect(sliceByCodePoint(text, 1, 2)).toBe("😀");
    expect(sliceByCodePoint(text, 0, codePointLength(text))).toBe(text);
    expect(compareCodePoints("a", "b")).toBeLessThan(0);
    expect(compareCodePoints("😀", "�")).toBeGreaterThan(0);
    expect(compareCodePoints("ab", "a")).toBeGreaterThan(0);
  });

  it("确定性包源码静态约束：无 npm / Node 内置 import、无时钟 / 随机 / 环境变量 / locale / Intl", () => {
    const files = listSourceFiles(SRC_DIR);
    expect(files.length).toBeGreaterThan(0);
    const codePointImplementations: string[] = [];
    for (const file of files) {
      const relPath = relative(SRC_DIR, file).split(sep).join("/");
      const raw = readFileSync(file, "utf8");
      const code = stripComments(raw);

      const importPattern =
        /\b(?:import|export)\s+(?:type\s+)?(?:[^"';]*?\s+from\s+)?["']([^"']+)["']/g;
      for (const match of code.matchAll(importPattern)) {
        const specifier = match[1] ?? "";
        expect(
          specifier.startsWith("./") ||
            specifier.startsWith("../") ||
            // 仅允许 `@handout/contracts` 及其 package.json#exports 声明的 `./ipc` 子路径
            specifier === "@handout/contracts" ||
            specifier === "@handout/contracts/ipc",
          `${relPath} has forbidden import specifier: ${specifier}`,
        ).toBe(true);
      }
      for (const token of [
        "Date.now",
        "Math.random",
        "randomUUID",
        "process.env",
        "new Date(",
        "performance.now",
        "Intl.",
        "setTimeout(",
        "setInterval(",
        "fetch(",
        "require(",
        "import(",
      ]) {
        expect(code.includes(token), `${relPath} must not contain ${token}`).toBe(false);
      }
      if (/\bfunction\s+(codePointLength|codePoints|sliceByCodePoint)\b/.test(code)) {
        codePointImplementations.push(relPath);
      }
    }
    expect(codePointImplementations).toEqual(["text/code-point.ts"]);
  });

  it("黄金夹具重复运行逐字节一致；参数 / 版本变化进入 binding；输出过契约 schema", () => {
    const golden = buildChunkFixture([
      headingNode("ch1", "chapter", "第一章", [
        headingNode("s1", "section", "第一节", [
          paragraphNode("s1-p", cnSentences(10, 50, "甲"), { page: 1 }),
        ]),
        headingNode("s2", "section", "第二节", [
          paragraphNode("s2-p", cnSentences(16, 50, "乙"), { page: 2 }),
        ]),
      ]),
    ]);
    const first = chunkHandout(golden.input);
    const second = chunkHandout(cloneJson(golden.input));
    if (!first.ok || !second.ok) {
      throw new Error("expected ok");
    }
    assertChunkInvariants(golden, first.result);
    expect(canonicalJson(first.result)).toBe(canonicalJson(second.result));

    const withCustomParams = chunkHandout(golden.input, {
      minChars: 200,
      maxChars: 300,
      overlapChars: 0,
    });
    if (!withCustomParams.ok) {
      throw new Error("expected ok");
    }
    expect(withCustomParams.result.binding.params).toEqual({
      minChars: 200,
      maxChars: 300,
      overlapChars: 0,
    });
    expect(canonicalJson(withCustomParams.result)).not.toBe(canonicalJson(first.result));
    assertChunkInvariants(golden, withCustomParams.result, {
      minChars: 200,
      maxChars: 300,
      overlapChars: 0,
    });

    // 参数快照与版本记录可复现：同参数重复运行一致
    const again = chunkHandout(golden.input, {
      minChars: 200,
      maxChars: 300,
      overlapChars: 0,
    });
    if (!again.ok) {
      throw new Error("expected ok");
    }
    expect(canonicalJson(again.result)).toBe(canonicalJson(withCustomParams.result));
  });
});
