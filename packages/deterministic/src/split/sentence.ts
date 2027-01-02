import {
  isWhitespaceCodePoint,
  lastVisibleIndexInRange,
  toCodePointValues,
} from "../text/visible-chars.ts";

/**
 * 确定性句界规则 `sentence-v1`（模块 2）。
 *
 * 输入：单个段落文本的码点序列（段内不含 `\n`）。输出：按阅读顺序的句段可见区间
 * `[start, end)`（`start` = 首可见码点下标，`end` = 末可见码点下标 + 1；段内空白不属于句段单元，
 * 相邻单元之间可有空白间隙；单元可见区间互不重叠）。
 *
 * 规则（`v1` 固定口径，变更须升版并更新黄金夹具）：
 * - 句末终止符：中文 `。`（U+3002）、`！`（U+FF01）、`？`（U+FF1F）、`…`（U+2026）；
 *   拉丁 `!`、`?`、`.`。连续终止符合并为一个终止符串（`？！`、`……`、`...`）；
 * - 句界位于终止符串之后，并吞并由闭合引号 / 括号组成的后缀集合
 *   `”’"'）)】]》」』〉>`；
 * - 拉丁终止符仅在后续为空白、段尾，或闭合引号 / 括号后接空白 / 段尾时成界；
 *   中文终止符无论后续是否为空白均成界；
 * - 英文 `.` 不作句界：前字符与后字符均为数字（`3.14` / `v1.2`）；紧邻前导词为内置缩写表
 *   （`Mr.`、`Mrs.`、`Ms.`、`Dr.`、`Prof.`、`etc.`、`e.g.`、`i.e.`、`vs.`、`Fig.`、`Eq.`、`No.`、`Vol.`）
 *   或单个大写字母（`A.`）；后字符不是空白 / 段尾 / 闭合引号括号（由拉丁规则覆盖）；
 * - 分号 / 冒号 / 逗号 / 顿号（`；;：:，,、`）不作句界，仅作超长句次级断点；
 * - 已文档化取舍（P0 不处理，P1 迭代）：`etc.` 不切；英文无空格连写（`Hi.There`）不切。
 *
 * 纯函数、零 I/O、不读时钟 / 随机 / 环境变量 / locale / `Intl`。
 */

/** 句段单元在段落内的可见区间（码点下标，左闭右开）。 */
export interface SentenceRange {
  start: number;
  end: number;
}

const CODE_POINT_TYPEWRITER_ELLIPSIS = 0x2026;
const CODE_POINT_IDEOGRAPHIC_FULL_STOP = 0x3002;
const CODE_POINT_FULLWIDTH_EXCLAMATION = 0xff01;
const CODE_POINT_FULLWIDTH_QUESTION = 0xff1f;
const CODE_POINT_EXCLAMATION = 0x0021;
const CODE_POINT_QUESTION = 0x003f;
const CODE_POINT_FULL_STOP = 0x002e;

const CHINESE_TERMINATORS: ReadonlySet<number> = new Set([
  CODE_POINT_IDEOGRAPHIC_FULL_STOP,
  CODE_POINT_FULLWIDTH_EXCLAMATION,
  CODE_POINT_FULLWIDTH_QUESTION,
  CODE_POINT_TYPEWRITER_ELLIPSIS,
]);

const LATIN_TERMINATORS: ReadonlySet<number> = new Set([
  CODE_POINT_EXCLAMATION,
  CODE_POINT_QUESTION,
  CODE_POINT_FULL_STOP,
]);

const CLOSING_QUOTES_AND_BRACKETS: ReadonlySet<number> = new Set([
  0x201d, // ”
  0x2019, // ’
  0x0022, // "
  0x0027, // '
  0xff09, // ）
  0x0029, // )
  0x3011, // 】
  0x005d, // ]
  0x300b, // 》
  0x300d, // 」
  0x300f, // 』
  0x3009, // 〉
  0x003e, // >
]);

/** 超长句次级断点标点（`oversize-v1`）：`，,；;：:、`。 */
export const SECONDARY_BREAK_CODE_POINTS: ReadonlySet<number> = new Set([
  0xff0c, // ，
  0x002c, // ,
  0xff1b, // ；
  0x003b, // ;
  0xff1a, // ：
  0x003a, // :
  0x3001, // 、
]);

/** 内置英文缩写表（不含末尾句点；`e.g.` / `i.e.` 的末点前导串分别为 `e.g` / `i.e`）。 */
const ABBREVIATIONS: readonly string[] = [
  "Mrs",
  "Prof",
  "Mr",
  "Ms",
  "Dr",
  "etc",
  "e.g",
  "i.e",
  "vs",
  "Fig",
  "Eq",
  "No",
  "Vol",
];

const MAX_ABBREVIATION_CODE_POINTS = 4;

/** 是否中文句末终止符。 */
export function isChineseSentenceTerminator(codePoint: number): boolean {
  return CHINESE_TERMINATORS.has(codePoint);
}

/** 是否拉丁句末终止符（`. ! ?`）。 */
export function isLatinSentenceTerminator(codePoint: number): boolean {
  return LATIN_TERMINATORS.has(codePoint);
}

/** 是否句末终止符（中文或拉丁）。 */
export function isSentenceTerminatorCodePoint(codePoint: number): boolean {
  return CHINESE_TERMINATORS.has(codePoint) || LATIN_TERMINATORS.has(codePoint);
}

/** 是否可紧随句末终止符的闭合引号 / 括号。 */
export function isClosingQuoteOrBracketCodePoint(codePoint: number): boolean {
  return CLOSING_QUOTES_AND_BRACKETS.has(codePoint);
}

/** 是否超长句次级断点标点（`，,；;：:、`）。 */
export function isSecondaryBreakCodePoint(codePoint: number): boolean {
  return SECONDARY_BREAK_CODE_POINTS.has(codePoint);
}

function isAsciiDigit(codePoint: number): boolean {
  return codePoint >= 0x30 && codePoint <= 0x39;
}

function isAsciiUpperLetter(codePoint: number): boolean {
  return codePoint >= 0x41 && codePoint <= 0x5a;
}

function isAsciiLetter(codePoint: number): boolean {
  return (codePoint >= 0x41 && codePoint <= 0x5a) || (codePoint >= 0x61 && codePoint <= 0x7a);
}

function isAsciiAlphanumeric(codePoint: number): boolean {
  return isAsciiDigit(codePoint) || isAsciiLetter(codePoint);
}

/** 英文 `.` 是否被抑制（数字小数点 / 缩写 / 单个大写字母）。 */
function isDotSuppressed(codePointsInParagraph: readonly number[], dotIndex: number): boolean {
  const previous = dotIndex > 0 ? (codePointsInParagraph[dotIndex - 1] ?? -1) : -1;
  const next =
    dotIndex + 1 < codePointsInParagraph.length ? (codePointsInParagraph[dotIndex + 1] ?? -1) : -1;
  if (isAsciiDigit(previous) && isAsciiDigit(next)) {
    return true;
  }
  const prefixStart = Math.max(0, dotIndex - MAX_ABBREVIATION_CODE_POINTS - 1);
  let prefix = "";
  for (let index = prefixStart; index < dotIndex; index += 1) {
    prefix += String.fromCodePoint(codePointsInParagraph[index] ?? 0);
  }
  for (const abbreviation of ABBREVIATIONS) {
    if (prefix.endsWith(abbreviation)) {
      const beforeIndex = dotIndex - abbreviation.length - 1;
      const beforeCodePoint = beforeIndex >= 0 ? (codePointsInParagraph[beforeIndex] ?? -1) : -1;
      if (!isAsciiAlphanumeric(beforeCodePoint)) {
        return true;
      }
    }
  }
  // 单个大写字母 + `.`（如 `A.`）：前一字符为大写字母且再前一位置不是字母 / 数字（或为段首）。
  if (dotIndex >= 1 && isAsciiUpperLetter(previous)) {
    const beforeCodePoint = dotIndex >= 2 ? (codePointsInParagraph[dotIndex - 2] ?? -1) : -1;
    if (!isAsciiAlphanumeric(beforeCodePoint)) {
      return true;
    }
  }
  return false;
}

/**
 * 若从 `startIndex` 起的终止符串构成句界，返回句界后的下标（已吞并闭合引号 / 括号）；否则返回 `null`。
 */
function matchSentenceBoundaryEnd(
  codePointsInParagraph: readonly number[],
  startIndex: number,
): number | null {
  const total = codePointsInParagraph.length;
  let end = startIndex;
  let hasChineseTerminator = false;
  while (end < total) {
    const codePoint = codePointsInParagraph[end] ?? 0;
    if (isChineseSentenceTerminator(codePoint)) {
      hasChineseTerminator = true;
    } else if (!isLatinSentenceTerminator(codePoint)) {
      break;
    }
    end += 1;
  }
  const runLength = end - startIndex;
  if (
    runLength === 1 &&
    codePointsInParagraph[startIndex] === CODE_POINT_FULL_STOP &&
    isDotSuppressed(codePointsInParagraph, startIndex)
  ) {
    return null;
  }
  while (end < total) {
    const codePoint = codePointsInParagraph[end] ?? 0;
    if (!isClosingQuoteOrBracketCodePoint(codePoint)) {
      break;
    }
    end += 1;
  }
  if (hasChineseTerminator) {
    return end;
  }
  // 拉丁终止符串：仅后续为空白或段尾时成界。
  if (end >= total) {
    return end;
  }
  const after = codePointsInParagraph[end] ?? 0;
  return isWhitespaceCodePoint(after) ? end : null;
}

/**
 * 对段落数值码点序列按 `sentence-v1` 切分为句段可见区间（段内码点下标，左闭右开）。
 * 空白段落返回空数组；调用方应传入 `toCodePointValues` 生成的数值码点（避免重复转换）。
 */
export function splitSentenceRanges(codePointsInParagraph: readonly number[]): SentenceRange[] {
  const total = codePointsInParagraph.length;
  const ranges: SentenceRange[] = [];
  let currentStart = -1;
  let index = 0;
  while (index < total) {
    const codePoint = codePointsInParagraph[index] ?? 0;
    if (isWhitespaceCodePoint(codePoint)) {
      index += 1;
      continue;
    }
    if (currentStart < 0) {
      currentStart = index;
    }
    if (isSentenceTerminatorCodePoint(codePoint)) {
      const boundaryEnd = matchSentenceBoundaryEnd(codePointsInParagraph, index);
      if (boundaryEnd !== null) {
        ranges.push({ start: currentStart, end: boundaryEnd });
        currentStart = -1;
        index = boundaryEnd;
        continue;
      }
    }
    index += 1;
  }
  if (currentStart >= 0) {
    const lastVisible = lastVisibleIndexInRange(codePointsInParagraph, currentStart, total);
    if (lastVisible >= currentStart) {
      ranges.push({ start: currentStart, end: lastVisible + 1 });
    }
  }
  return ranges;
}

/** 对单个段落文本按 `sentence-v1` 切分为句段可见区间（段内码点下标，左闭右开）。 */
export function segmentSentenceRanges(text: string): SentenceRange[] {
  return splitSentenceRanges(toCodePointValues(text));
}
