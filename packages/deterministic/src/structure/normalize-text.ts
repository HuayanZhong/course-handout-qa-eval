/**
 * 文本规范化 `textNormalizationVersion = v1`（`textNormalizationVersion v1`，纯确定性）。
 *
 * 规则（v2 §3.4.1 + v3 A1 / A3）：
 * 1. 去掉 BOM（`U+FEFF`）；
 * 2. 换行统一为 `\n`（`\r\n` / `\r` / `U+2028` / `U+2029`）；
 * 3. Unicode NFC（码点级保留来源页归属）；
 * 4. 去行尾空白、段落内换行合并：换行两侧相邻非空白字符均为 CJK 时直接连接，否则以单空格连接；
 * 5. 连续空白折叠为单空格（空白集合与 `visible-v1` 相同，保持下游可见字符口径一致）；
 * 6. 去首尾空白；规范化结果不含 `\n`。
 *
 * 页归属映射（A3）：被删除字符无输出；合并 / 插入的空白继承其左侧相邻来源码点的页；
 * 输出开头的空白继承其右侧首个来源码点页（输出最终再去首尾空白，开头空白不会保留）；
 * NFC 合成后的输出码点继承其 NFD 展开中首个来源码点的页。
 *
 * 纯函数、零 I/O、不读时钟 / 随机 / 环境变量。`textNormalizationVersion` 变更须升版并复核。
 */

import { codePoints } from "../text/code-point.ts";
import type { PageRun } from "./types.ts";

interface TaggedCodePoint {
  ch: string;
  page: number;
}

/**
 * 规范化空白码点集合（与 `visible-v1` 同一组码点；`visible-v1` 常量单一定义在
 * `@handout/contracts` 的 `config/chunking`，待其落地后由代码库管理员评估合并为单一引用）。
 */
const NORMALIZATION_WHITESPACE: ReadonlySet<number> = new Set<number>([
  0x0009, 0x000a, 0x000b, 0x000c, 0x000d, 0x0020, 0x0085, 0x00a0, 0x1680, 0x2000, 0x2001, 0x2002,
  0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f,
  0x3000,
]);

function isWhitespaceCodePoint(codePoint: number): boolean {
  return NORMALIZATION_WHITESPACE.has(codePoint);
}

function isWhitespaceChar(ch: string): boolean {
  return isWhitespaceCodePoint(ch.codePointAt(0) ?? 0);
}

/**
 * CJK 邻接判定：汉字（含扩展区）、假名、谚文、CJK 标点 / 全角形式与常见中文引号 / 省略号 / 破折号。
 * 仅影响「换行合并」是否插入空格，不影响其它规范化步骤。
 */
function isCjkCodePoint(codePoint: number): boolean {
  return (
    codePoint === 0x2014 ||
    (codePoint >= 0x2018 && codePoint <= 0x201f) ||
    codePoint === 0x2026 ||
    (codePoint >= 0x2e80 && codePoint <= 0x2eff) ||
    (codePoint >= 0x3001 && codePoint <= 0x303f) ||
    (codePoint >= 0x3040 && codePoint <= 0x30ff) ||
    (codePoint >= 0x3100 && codePoint <= 0x312f) ||
    (codePoint >= 0x3190 && codePoint <= 0x31ff) ||
    (codePoint >= 0x3400 && codePoint <= 0x4dbf) ||
    (codePoint >= 0x4e00 && codePoint <= 0x9fff) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7af) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0xfe30 && codePoint <= 0xfe4f) ||
    (codePoint >= 0xff01 && codePoint <= 0xff60) ||
    (codePoint >= 0xffe0 && codePoint <= 0xffe6) ||
    (codePoint >= 0x20000 && codePoint <= 0x2fa1f) ||
    (codePoint >= 0x30000 && codePoint <= 0x323af)
  );
}

/** 校验 `pageRuns` 以码点为单位连续覆盖 `text` 的 `[0, codePointLength(text))` 且页号非降。 */
export function assertPageRunsCoverText(text: string, pageRuns: readonly PageRun[]): void {
  assertPageRunsCoverLength(codePoints(text).length, pageRuns);
}

function assertPageRunsCoverLength(length: number, pageRuns: readonly PageRun[]): void {
  if (length === 0) {
    if (pageRuns.length !== 0) {
      throw new RangeError("pageRuns must be empty for empty text");
    }
    return;
  }
  if (pageRuns.length === 0) {
    throw new RangeError("pageRuns must not be empty for non-empty text");
  }
  let cursor = 0;
  let previousPage = 0;
  for (const run of pageRuns) {
    if (!Number.isInteger(run.page) || run.page < 1) {
      throw new RangeError("pageRuns.page must be an integer >= 1");
    }
    if (!Number.isInteger(run.start) || !Number.isInteger(run.end)) {
      throw new RangeError("pageRuns bounds must be integers");
    }
    if (run.start !== cursor || run.end <= run.start || run.end > length) {
      throw new RangeError(
        `pageRuns must contiguously cover 0..${String(length)}; got [${String(run.start)}, ${String(run.end)}) at cursor ${String(cursor)}`,
      );
    }
    if (run.page < previousPage) {
      throw new RangeError("pageRuns.page must be non-decreasing");
    }
    previousPage = run.page;
    cursor = run.end;
  }
  if (cursor !== length) {
    throw new RangeError(`pageRuns must cover 0..${String(length)}; ended at ${String(cursor)}`);
  }
}

/** 把原始文本 + 相对原始文本的 `pageRuns` 展开为逐码点的 `{ ch, page }` 序列。 */
export function tagCodePointsWithPages(
  text: string,
  pageRuns: readonly PageRun[],
): TaggedCodePoint[] {
  const points = codePoints(text);
  assertPageRunsCoverLength(points.length, pageRuns);
  const tagged: TaggedCodePoint[] = [];
  for (const run of pageRuns) {
    for (let offset = run.start; offset < run.end; offset += 1) {
      const ch = points[offset];
      if (ch === undefined) {
        throw new RangeError(`pageRuns endpoint ${String(offset)} out of range`);
      }
      tagged.push({ ch, page: run.page });
    }
  }
  return tagged;
}

function stripBomAndUnifyNewlines(input: readonly TaggedCodePoint[]): TaggedCodePoint[] {
  const out: TaggedCodePoint[] = [];
  for (let index = 0; index < input.length; index += 1) {
    const current = input[index];
    if (current === undefined) {
      continue;
    }
    if (current.ch === "\uFEFF") {
      continue;
    }
    if (current.ch === "\r") {
      const next = input[index + 1];
      if (next !== undefined && next.ch === "\n") {
        index += 1;
      }
      out.push({ ch: "\n", page: current.page });
      continue;
    }
    if (current.ch === "\u2028" || current.ch === "\u2029") {
      out.push({ ch: "\n", page: current.page });
      continue;
    }
    out.push(current);
  }
  return out;
}

/**
 * 对带页归属的码点序列做 NFC：输出码点继承其 NFD 展开中首个来源码点的页归属。
 *
 * 逐码点 NFD 拼接可能因组合记号规范重排与整串 NFD 顺序不同，因此按「分解字符 → 来源页队列」
 * 消费（NFC 输出码点的 NFD 展开逐个取该字符最早的未消费来源页），既处理组合合成也处理规范重排。
 */
function applyNfcWithPages(input: readonly TaggedCodePoint[]): TaggedCodePoint[] {
  if (input.length === 0) {
    return [];
  }
  const raw = input.map((item) => item.ch).join("");
  const nfc = raw.normalize("NFC");
  if (nfc === raw) {
    return input.slice();
  }

  const pagesByDecomposedChar = new Map<string, number[]>();
  for (const item of input) {
    for (const decomposed of codePoints(item.ch.normalize("NFD"))) {
      const list = pagesByDecomposedChar.get(decomposed);
      if (list === undefined) {
        pagesByDecomposedChar.set(decomposed, [item.page]);
      } else {
        list.push(item.page);
      }
    }
  }
  const consumedByChar = new Map<string, number>();
  const result: TaggedCodePoint[] = [];
  for (const output of codePoints(nfc)) {
    const expansion = codePoints(output.normalize("NFD"));
    let firstPage: number | null = null;
    for (let index = 0; index < expansion.length; index += 1) {
      const expandedChar = expansion[index];
      if (expandedChar === undefined) {
        continue;
      }
      const list = pagesByDecomposedChar.get(expandedChar);
      const consumed = consumedByChar.get(expandedChar) ?? 0;
      const page = list?.[consumed];
      if (page === undefined) {
        throw new Error("normalizeText: NFC/NFD code point alignment failed");
      }
      consumedByChar.set(expandedChar, consumed + 1);
      if (index === 0) {
        firstPage = page;
      }
    }
    if (firstPage === null) {
      throw new Error("normalizeText: NFC/NFD code point alignment failed");
    }
    result.push({ ch: output, page: firstPage });
  }
  return result;
}

function normalizeTagged(input: readonly TaggedCodePoint[]): { text: string; runs: PageRun[] } {
  const normalized = applyNfcWithPages(stripBomAndUnifyNewlines(input));

  const words: TaggedCodePoint[][] = [];
  const gaps: { hasNewline: boolean }[] = [];
  let index = 0;
  while (index < normalized.length) {
    let hasNewline = false;
    let gapItem = normalized[index];
    while (gapItem !== undefined && isWhitespaceChar(gapItem.ch)) {
      if (gapItem.ch === "\n") {
        hasNewline = true;
      }
      index += 1;
      gapItem = normalized[index];
    }
    if (gapItem === undefined) {
      break;
    }
    if (words.length > 0) {
      gaps.push({ hasNewline });
    }
    const word: TaggedCodePoint[] = [];
    gapItem = normalized[index];
    while (gapItem !== undefined && !isWhitespaceChar(gapItem.ch)) {
      word.push(gapItem);
      index += 1;
      gapItem = normalized[index];
    }
    words.push(word);
  }

  const output: TaggedCodePoint[] = [];
  for (let wordIndex = 0; wordIndex < words.length; wordIndex += 1) {
    const word = words[wordIndex];
    if (word === undefined) {
      continue;
    }
    if (wordIndex > 0) {
      const gap = gaps[wordIndex - 1];
      const previousWord = words[wordIndex - 1];
      const left = previousWord?.[previousWord.length - 1];
      const right = word[0];
      if (gap === undefined || left === undefined || right === undefined) {
        throw new Error("normalizeText: malformed word/gap structure");
      }
      const leftCjk = isCjkCodePoint(left.ch.codePointAt(0) ?? 0);
      const rightCjk = isCjkCodePoint(right.ch.codePointAt(0) ?? 0);
      if (!(gap.hasNewline && leftCjk && rightCjk)) {
        // Inserted whitespace inherits the page of its left adjacent source code point.
        output.push({ ch: " ", page: left.page });
      }
    }
    for (const item of word) {
      output.push(item);
    }
  }

  const text = output.map((item) => item.ch).join("");
  const runs: PageRun[] = [];
  for (let outputIndex = 0; outputIndex < output.length; outputIndex += 1) {
    const item = output[outputIndex];
    if (item === undefined) {
      continue;
    }
    const last = runs[runs.length - 1];
    if (last !== undefined && last.page === item.page) {
      last.end = outputIndex + 1;
    } else {
      runs.push({ page: item.page, start: outputIndex, end: outputIndex + 1 });
    }
  }
  return { text, runs };
}

/** 文本规范化 v1（纯文本入口；合并文本等不需要页归属的场景）。 */
export function normalizeText(text: string): string {
  if (text.length === 0) {
    return "";
  }
  return normalizeTagged(codePoints(text).map((ch) => ({ ch, page: 0 }))).text;
}

/** 带码点级页归属的文本规范化（A3）：输出 `pageRuns` 相对规范化后的文本。 */
export function normalizeTextWithPages(
  text: string,
  pageRuns: readonly PageRun[],
): { text: string; pageRuns: PageRun[] } {
  if (text.length === 0) {
    assertPageRunsCoverText(text, pageRuns);
    return { text: "", pageRuns: [] };
  }
  const tagged = tagCodePointsWithPages(text, pageRuns);
  const normalized = normalizeTagged(tagged);
  return { text: normalized.text, pageRuns: normalized.runs };
}

/**
 * 多段拼接（各段以单个 `\n` 连接，分隔符继承左段末码点页）后规范化并保留页归属。
 * 用于段落合并（`normalizeText(parts.join("\n"))` 的页归属版本）。
 */
export function normalizePartsWithPages(
  parts: readonly { text: string; pageRuns: readonly PageRun[] }[],
): { text: string; pageRuns: PageRun[] } {
  if (parts.length === 0) {
    return { text: "", pageRuns: [] };
  }
  const joined: TaggedCodePoint[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (part === undefined) {
      continue;
    }
    if (part.text.length === 0) {
      throw new RangeError("normalizePartsWithPages: part text must be non-empty");
    }
    const tagged = tagCodePointsWithPages(part.text, part.pageRuns);
    if (index > 0) {
      const previousLast = joined[joined.length - 1];
      if (previousLast === undefined) {
        throw new Error("normalizePartsWithPages: missing previous code point");
      }
      joined.push({ ch: "\n", page: previousLast.page });
    }
    for (const item of tagged) {
      joined.push(item);
    }
  }
  const normalized = normalizeTagged(joined);
  return { text: normalized.text, pageRuns: normalized.runs };
}
