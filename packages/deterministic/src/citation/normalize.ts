/**
 * 引用原文规范化（规则版本常量 + 前向 / 反向偏移映射）—— 纯确定性实现。
 * 在线问答与模块 4 评测必须复用同一实现（架构师 C5-6）。
 *
 * 规则（版本 `citation-normalize-v1`）：
 * 1. 逐码点做 Unicode NFKC 兼容规范化（全角字母 / 数字 / 标点 → 半角等）；
 * 2. 空白折叠：任意连续空白（空格、制表、换行、全角空格等）折叠为单个半角空格；
 * 3. 标点统一：常见中文 / 变体标点映射到统一形态；
 * 4. 去除首尾空白；
 * 5. 大小写保持敏感（逐字定位）；同时输出规范化文本每个 UTF-16 单元对应的原始 UTF-16 区间，
 *    供 `locateQuotedText` 还原原始字符偏移。
 */

/** 规范化规则版本（进校验记录 / trace，规则变化时递增）。 */
export const CITATION_NORMALIZATION_VERSION = "citation-normalize-v1";

export interface NormalizedText {
  /** 规范化后的文本。 */
  text: string;
  /** `startOffsets[i]`：规范化文本第 i 个 UTF-16 单元映射到的原始文本起始偏移（含）。 */
  startOffsets: number[];
  /** `endOffsets[i]`：规范化文本第 i 个 UTF-16 单元映射到的原始文本结束偏移（不含）。 */
  endOffsets: number[];
}

/** 标点统一表（键为 NFKC 之后的码点，值为统一形态）。 */
const PUNCTUATION_CANONICAL: Readonly<Record<string, string>> = {
  "。": ".", // 。
  "、": ",", // 、
  "“": '"', // “
  "”": '"', // ”
  "「": '"', // 「
  "」": '"', // 」
  "『": '"', // 『
  "』": '"', // 』
  "‘": "'", // ‘
  "’": "'", // ’
  "《": "<", // 《
  "》": ">", // 》
  "【": "[", // 【
  "】": "]", // 】
  "—": "-", // —（em dash）
  "–": "-", // –（en dash）
  "―": "-", // ―
  "−": "-", // −
  "〜": "~", // 〜
  "・": "·", // ・
};

function canonicalizePunctuation(char: string): string {
  return PUNCTUATION_CANONICAL[char] ?? char;
}

const WHITESPACE_RE = /\s/u;

interface CharEntry {
  char: string;
  start: number;
  end: number;
}

/** 规范化并保留反向偏移映射（纯函数；UTF-16 偏移单位）。 */
export function normalizeWithOffsets(input: string): NormalizedText {
  const entries: CharEntry[] = [];
  let originalIndex = 0;

  for (const originalChar of input) {
    const charStart = originalIndex;
    const charEnd = originalIndex + originalChar.length;
    originalIndex = charEnd;

    const normalizedCodePoint = originalChar.normalize("NFKC");
    for (const normalizedChar of normalizedCodePoint) {
      const mapped = canonicalizePunctuation(normalizedChar);
      for (const unitChar of mapped) {
        if (WHITESPACE_RE.test(unitChar)) {
          // 连续空白折叠为单个半角空格；保留整个空白区间映射（start 取首、end 随连续空白延长）。
          const last = entries[entries.length - 1];
          if (last !== undefined && last.char === " ") {
            last.end = charEnd;
          } else {
            entries.push({ char: " ", start: charStart, end: charEnd });
          }
        } else {
          // 每个码点记录一份映射（代理对在输出阶段按 UTF-16 单元展开）。
          entries.push({ char: unitChar, start: charStart, end: charEnd });
        }
      }
    }
  }

  // 去除首尾空白。
  let startIndex = 0;
  let endIndex = entries.length;
  while (startIndex < endIndex && entries[startIndex]?.char === " ") {
    startIndex += 1;
  }
  while (endIndex > startIndex && entries[endIndex - 1]?.char === " ") {
    endIndex -= 1;
  }
  const trimmed = entries.slice(startIndex, endIndex);

  let text = "";
  const startOffsets: number[] = [];
  const endOffsets: number[] = [];
  for (const entry of trimmed) {
    text += entry.char;
    for (let unit = 0; unit < entry.char.length; unit += 1) {
      startOffsets.push(entry.start);
      endOffsets.push(entry.end);
    }
  }
  return { text, startOffsets, endOffsets };
}

/** 规范化文本（不关心偏移时使用；规则与 `normalizeWithOffsets` 一致）。 */
export function normalizeText(input: string): string {
  return normalizeWithOffsets(input).text;
}
