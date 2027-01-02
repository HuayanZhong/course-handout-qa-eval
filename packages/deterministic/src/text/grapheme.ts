import { codePoints } from "./code-point.ts";

/**
 * 确定性字素簇边界规则 `grapheme-v1`（模块 2 超长句硬切防拆保护）。
 *
 * 规则（显式码点范围表，不调用 `Intl` / `Intl.Segmenter`，不受运行环境 locale / Unicode 版本差异影响）：
 * - 区域指示符（`U+1F1E6–U+1F1FF`）成对组成一个簇；
 * - 谚文 Jamo：L + V + T、预组合 LV + T 归入同一簇；
 * - 基码点后连续的组合记号（Mn / Mc / Me 显式范围表）、变体选择符（`U+FE00–FE0F`、
 *   `U+E0100–E01EF`）、肤色修饰符（`U+1F3FB–U+1F3FF`）、标签字符（`U+E0020–U+E007F`）
 *   归入同一簇；
 * - 零宽连接符 `U+200D`（ZWJ）连同其后一个码点并入当前簇（ZWJ 序列不拆开）。
 *
 * 范围表为 `v1` 固定口径：扩充范围须升版 `grapheme-v2` 并更新黄金夹具。
 * 纯函数、零依赖、零 I/O。
 */

type CodePointRange = readonly [start: number, end: number];

/** 组合记号（Unicode 类别 Mn / Mc / Me 的常用显式范围表，v1 固定）。 */
const COMBINING_MARK_RANGES: readonly CodePointRange[] = [
  [0x0300, 0x036f],
  [0x0483, 0x0489],
  [0x0591, 0x05bd],
  [0x05bf, 0x05bf],
  [0x05c1, 0x05c2],
  [0x05c4, 0x05c5],
  [0x05c7, 0x05c7],
  [0x0610, 0x061a],
  [0x064b, 0x065f],
  [0x0670, 0x0670],
  [0x06d6, 0x06dc],
  [0x06df, 0x06e4],
  [0x06e7, 0x06e8],
  [0x06ea, 0x06ed],
  [0x0711, 0x0711],
  [0x0730, 0x074a],
  [0x07a6, 0x07b0],
  [0x07eb, 0x07f3],
  [0x07fd, 0x07fd],
  [0x0816, 0x0819],
  [0x081b, 0x0823],
  [0x0825, 0x0827],
  [0x0829, 0x082d],
  [0x0859, 0x085b],
  [0x0898, 0x089f],
  [0x08ca, 0x08e1],
  [0x08e3, 0x0903],
  [0x093a, 0x093c],
  [0x093e, 0x094f],
  [0x0951, 0x0957],
  [0x0962, 0x0963],
  [0x0981, 0x0983],
  [0x09bc, 0x09bc],
  [0x09be, 0x09c4],
  [0x09c7, 0x09c8],
  [0x09cb, 0x09cd],
  [0x09d7, 0x09d7],
  [0x09e2, 0x09e3],
  [0x09fe, 0x09fe],
  [0x0a01, 0x0a03],
  [0x0a3c, 0x0a3c],
  [0x0a3e, 0x0a42],
  [0x0a47, 0x0a48],
  [0x0a4b, 0x0a4d],
  [0x0a51, 0x0a51],
  [0x0a70, 0x0a71],
  [0x0a75, 0x0a75],
  [0x0a81, 0x0a83],
  [0x0abc, 0x0abc],
  [0x0abe, 0x0ac5],
  [0x0ac7, 0x0ac9],
  [0x0acb, 0x0acd],
  [0x0ae2, 0x0ae3],
  [0x0afa, 0x0aff],
  [0x0b01, 0x0b03],
  [0x0b3c, 0x0b3c],
  [0x0b3e, 0x0b44],
  [0x0b47, 0x0b48],
  [0x0b4b, 0x0b4d],
  [0x0b55, 0x0b57],
  [0x0b62, 0x0b63],
  [0x0b82, 0x0b82],
  [0x0bbe, 0x0bc2],
  [0x0bc6, 0x0bc8],
  [0x0bca, 0x0bcd],
  [0x0bd7, 0x0bd7],
  [0x0c00, 0x0c04],
  [0x0c3c, 0x0c3c],
  [0x0c3e, 0x0c44],
  [0x0c46, 0x0c48],
  [0x0c4a, 0x0c4d],
  [0x0c55, 0x0c56],
  [0x0c62, 0x0c63],
  [0x0c81, 0x0c83],
  [0x0cbc, 0x0cbc],
  [0x0cbe, 0x0cc4],
  [0x0cc6, 0x0cc8],
  [0x0cca, 0x0ccd],
  [0x0cd5, 0x0cd6],
  [0x0ce2, 0x0ce3],
  [0x0cf3, 0x0cf3],
  [0x0d00, 0x0d03],
  [0x0d3b, 0x0d3c],
  [0x0d3e, 0x0d44],
  [0x0d46, 0x0d48],
  [0x0d4a, 0x0d4d],
  [0x0d57, 0x0d57],
  [0x0d62, 0x0d63],
  [0x0d81, 0x0d83],
  [0x0dca, 0x0dca],
  [0x0dcf, 0x0dd4],
  [0x0dd6, 0x0dd6],
  [0x0dd8, 0x0ddf],
  [0x0df2, 0x0df3],
  [0x0e31, 0x0e31],
  [0x0e34, 0x0e3a],
  [0x0e47, 0x0e4e],
  [0x0eb1, 0x0eb1],
  [0x0eb4, 0x0ebc],
  [0x0ec8, 0x0ecd],
  [0x0f18, 0x0f19],
  [0x0f35, 0x0f35],
  [0x0f37, 0x0f37],
  [0x0f39, 0x0f39],
  [0x0f3e, 0x0f3f],
  [0x0f71, 0x0f84],
  [0x0f86, 0x0f87],
  [0x0f8d, 0x0f97],
  [0x0f99, 0x0fbc],
  [0x0fc6, 0x0fc6],
  [0x102b, 0x103e],
  [0x1056, 0x1059],
  [0x105e, 0x1060],
  [0x1062, 0x1064],
  [0x1067, 0x106d],
  [0x1071, 0x1074],
  [0x1082, 0x108d],
  [0x108f, 0x108f],
  [0x109a, 0x109d],
  [0x135d, 0x135f],
  [0x1712, 0x1714],
  [0x1732, 0x1734],
  [0x1752, 0x1753],
  [0x1772, 0x1773],
  [0x17b4, 0x17b5],
  [0x17b6, 0x17d3],
  [0x17dd, 0x17dd],
  [0x180b, 0x180d],
  [0x180f, 0x180f],
  [0x1885, 0x1886],
  [0x18a9, 0x18a9],
  [0x1920, 0x192b],
  [0x1930, 0x193b],
  [0x1a17, 0x1a1b],
  [0x1a55, 0x1a5e],
  [0x1a60, 0x1a7c],
  [0x1a7f, 0x1a7f],
  [0x1ab0, 0x1ace],
  [0x1b00, 0x1b04],
  [0x1b34, 0x1b44],
  [0x1b6b, 0x1b73],
  [0x1b80, 0x1b82],
  [0x1ba1, 0x1bad],
  [0x1be6, 0x1bf3],
  [0x1c24, 0x1c37],
  [0x1cd0, 0x1cd2],
  [0x1cd4, 0x1ce8],
  [0x1ced, 0x1ced],
  [0x1cf2, 0x1cf4],
  [0x1cf7, 0x1cf9],
  [0x1dc0, 0x1dff],
  [0x20d0, 0x20f0],
  [0x2cef, 0x2cf1],
  [0x2d7f, 0x2d7f],
  [0x2de0, 0x2dff],
  [0x302a, 0x302f],
  [0x3099, 0x309a],
  [0xa66f, 0xa672],
  [0xa674, 0xa67d],
  [0xa69e, 0xa69f],
  [0xa6f0, 0xa6f1],
  [0xa802, 0xa802],
  [0xa806, 0xa806],
  [0xa80b, 0xa80b],
  [0xa823, 0xa827],
  [0xa82c, 0xa82c],
  [0xa880, 0xa881],
  [0xa8b4, 0xa8c5],
  [0xa8e0, 0xa8f1],
  [0xa8ff, 0xa8ff],
  [0xa926, 0xa92d],
  [0xa947, 0xa953],
  [0xa980, 0xa983],
  [0xa9b3, 0xa9c0],
  [0xa9e5, 0xa9e5],
  [0xaa29, 0xaa36],
  [0xaa43, 0xaa43],
  [0xaa4c, 0xaa4d],
  [0xaa7b, 0xaa7d],
  [0xaab0, 0xaab0],
  [0xaab2, 0xaab4],
  [0xaab7, 0xaab8],
  [0xaabe, 0xaabf],
  [0xaac1, 0xaac1],
  [0xaaeb, 0xaaef],
  [0xaaf5, 0xaaf6],
  [0xabe3, 0xabea],
  [0xabec, 0xabed],
  [0xfb1e, 0xfb1e],
  [0xfe20, 0xfe2f],
  [0xfe33, 0xfe34],
  [0xfe4d, 0xfe4f],
  [0xff9e, 0xff9f],
  [0x101fd, 0x101fd],
  [0x102e0, 0x102e0],
  [0x10376, 0x1037a],
  [0x10a01, 0x10a03],
  [0x10a05, 0x10a06],
  [0x10a0c, 0x10a0f],
  [0x10a38, 0x10a3a],
  [0x10a3f, 0x10a3f],
  [0x10ae5, 0x10ae6],
  [0x1d165, 0x1d169],
  [0x1d16d, 0x1d172],
  [0x1d17b, 0x1d182],
  [0x1d185, 0x1d18b],
  [0x1d1aa, 0x1d1ad],
  [0x1d242, 0x1d244],
  [0x1e000, 0x1e006],
  [0x1e008, 0x1e018],
  [0x1e01b, 0x1e021],
  [0x1e023, 0x1e024],
  [0x1e026, 0x1e02a],
  [0x1e130, 0x1e136],
  [0x1e2ec, 0x1e2ef],
  [0x1e8d0, 0x1e8d6],
  [0x1e944, 0x1e94a],
];

const ZERO_WIDTH_JOINER = 0x200d;

function codePointFromCodes(codes: readonly number[], index: number): number {
  return codes[index] ?? 0;
}

function inRanges(codePoint: number, ranges: readonly CodePointRange[]): boolean {
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const range = ranges[mid];
    if (range === undefined) {
      return false;
    }
    if (codePoint < range[0]) {
      high = mid - 1;
    } else if (codePoint > range[1]) {
      low = mid + 1;
    } else {
      return true;
    }
  }
  return false;
}

/** 是否组合记号（Mn / Mc / Me）；`grapheme-v1` 固定范围表。 */
export function isCombiningMarkCodePoint(codePoint: number): boolean {
  return inRanges(codePoint, COMBINING_MARK_RANGES);
}

/** 是否并入前一簇的延伸类码点（组合记号、变体选择符、肤色修饰符、标签字符）。 */
export function isGraphemeExtenderCodePoint(codePoint: number): boolean {
  if (isCombiningMarkCodePoint(codePoint)) {
    return true;
  }
  if (codePoint >= 0xfe00 && codePoint <= 0xfe0f) {
    return true;
  }
  if (codePoint >= 0x1f3fb && codePoint <= 0x1f3ff) {
    return true;
  }
  if (codePoint >= 0xe0020 && codePoint <= 0xe007f) {
    return true;
  }
  if (codePoint >= 0xe0100 && codePoint <= 0xe01ef) {
    return true;
  }
  return false;
}

/** 是否区域指示符（`U+1F1E6–U+1F1FF`，成对组成旗帜簇）。 */
export function isRegionalIndicatorCodePoint(codePoint: number): boolean {
  return codePoint >= 0x1f1e6 && codePoint <= 0x1f1ff;
}

function isHangulL(codePoint: number): boolean {
  return codePoint >= 0x1100 && codePoint <= 0x115f;
}

function isHangulV(codePoint: number): boolean {
  return codePoint >= 0x1160 && codePoint <= 0x11a7;
}

function isHangulT(codePoint: number): boolean {
  return codePoint >= 0x11a8 && codePoint <= 0x11ff;
}

function isPrecomposedHangulLV(codePoint: number): boolean {
  if (codePoint < 0xac00 || codePoint > 0xd7a3) {
    return false;
  }
  return (codePoint - 0xac00) % 28 === 0;
}

/**
 * 计算数值码点序列的字素簇边界（码点下标，升序；恒以 `0` 开头、以 `codes.length` 结尾）。
 * 边界 `b` 表示一个簇占据 `[b[i], b[i+1])`。
 */
export function graphemeBoundariesFromCodes(codes: readonly number[]): number[] {
  const boundaries: number[] = [0];
  const total = codes.length;
  let index = 0;
  while (index < total) {
    const first = codePointFromCodes(codes, index);
    let next = index + 1;
    if (isRegionalIndicatorCodePoint(first)) {
      if (next < total && isRegionalIndicatorCodePoint(codePointFromCodes(codes, next))) {
        next += 1;
      }
    } else if (isHangulL(first)) {
      if (next < total && isHangulV(codePointFromCodes(codes, next))) {
        next += 1;
      }
      if (next < total && isHangulT(codePointFromCodes(codes, next))) {
        next += 1;
      }
    } else if (isPrecomposedHangulLV(first)) {
      if (next < total && isHangulT(codePointFromCodes(codes, next))) {
        next += 1;
      }
    }
    // 簇基础部分（基码点 / 区域指示符对 / 谚文音节）之后统一吸收延伸码点与 ZWJ 序列。
    while (next < total) {
      const codePoint = codePointFromCodes(codes, next);
      if (isGraphemeExtenderCodePoint(codePoint)) {
        next += 1;
        continue;
      }
      if (codePoint === ZERO_WIDTH_JOINER) {
        next += next + 1 < total ? 2 : 1;
        continue;
      }
      break;
    }
    boundaries.push(next);
    index = next;
  }
  return boundaries;
}

/** 计算码点字符串序列的字素簇边界。 */
export function graphemeBoundaries(points: readonly string[]): number[] {
  return graphemeBoundariesFromCodes(points.map((point) => point.codePointAt(0) ?? 0));
}

/** 返回不大于 `index` 的最大字素簇边界（用于硬切点左移到簇边界）。 */
export function graphemeBoundaryAtOrBefore(boundaries: readonly number[], index: number): number {
  let low = 0;
  let high = boundaries.length - 1;
  let result = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const value = boundaries[mid];
    if (value === undefined) {
      break;
    }
    if (value <= index) {
      result = value;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return result;
}

/** 按 `grapheme-v1` 把字符串拆为字素簇序列。 */
export function splitGraphemes(text: string): string[] {
  const points = codePoints(text);
  const boundaries = graphemeBoundariesFromCodes(points.map((point) => point.codePointAt(0) ?? 0));
  const clusters: string[] = [];
  for (let index = 0; index + 1 < boundaries.length; index += 1) {
    const start = boundaries[index] ?? 0;
    const end = boundaries[index + 1] ?? start;
    clusters.push(points.slice(start, end).join(""));
  }
  return clusters;
}
