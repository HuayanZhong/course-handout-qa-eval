/**
 * Unicode 码点工具（模块 1 / 模块 2 共用唯一实现，`A1` 坐标口径）。
 *
 * - 所有字符偏移（`charStart` / `charEnd`、`pageSegments`、`pageSpans`）以 Unicode 码点计数，
 *   左闭右开 `[start, end)`；代理对（如 emoji）计 1 个码点、不拆分。
 * - 纯函数、零依赖、零 I/O、不读时钟 / 随机 / 环境变量。
 * - 禁止在 `structure/`、`split/`、`contracts/` 另行实现码点计数 / 切片 / 比较。
 */

/** 把字符串拆为 Unicode 码点序列（每个元素是单个码点对应的字符串）。 */
export function codePoints(text: string): string[] {
  return Array.from(text);
}

/** 字符串的 Unicode 码点长度（`codePointLength("😀") === 1`，区别于 `String.length === 2`）。 */
export function codePointLength(text: string): number {
  let count = 0;
  for (const _ of text) {
    count += 1;
  }
  return count;
}

/**
 * 按 Unicode 码点下标切片，左闭右开 `[start, end)`；`end` 缺省为码点长度。
 *
 * 边界严格：`start` / `end` 必须为整数且满足 `0 <= start <= end <= codePointLength(text)`，
 * 否则抛 `RangeError`（越界偏移是调用方 bug，静默截断会破坏不变量）。
 */
export function sliceByCodePoint(
  text: string,
  start: number,
  end: number = codePointLength(text),
): string {
  if (!Number.isInteger(start) || !Number.isInteger(end)) {
    throw new RangeError(`sliceByCodePoint: non-integer bounds [${String(start)}, ${String(end)})`);
  }
  const length = codePointLength(text);
  if (start < 0 || end < start || end > length) {
    throw new RangeError(
      `sliceByCodePoint: bounds [${String(start)}, ${String(end)}) out of range 0..${String(length)}`,
    );
  }
  return text.slice(
    utf16OffsetAtCodePointIndex(text, start),
    utf16OffsetAtCodePointIndex(text, end),
  );
}

/** 返回第 `index` 个码点（0 起始，`index <= codePointLength(text)`）对应的 UTF-16 偏移。 */
function utf16OffsetAtCodePointIndex(text: string, index: number): number {
  let codePointIndex = 0;
  let offset = 0;
  while (codePointIndex < index) {
    const codePoint = text.codePointAt(offset) ?? 0;
    offset += codePoint > 0xffff ? 2 : 1;
    codePointIndex += 1;
  }
  return offset;
}

/**
 * 按 Unicode 码点序比较两个字符串（字典序）：逐码点比较码点数值，前缀短者小。
 *
 * 与 JS 默认 `<`（按 UTF-16 code unit 比较）不同：例如 `"😀"`（U+1F600）按码点序大于 `"�"`，
 * 而按 UTF-16 比较会因高代理 `0xD83D < 0xFFFD` 得到相反结果。`canonicalJson` 的对象键排序依赖此函数。
 */
export function compareCodePoints(a: string, b: string): number {
  const left = a[Symbol.iterator]();
  const right = b[Symbol.iterator]();
  for (;;) {
    const l = left.next();
    const r = right.next();
    if (l.done === true && r.done === true) {
      return 0;
    }
    if (l.done === true) {
      return -1;
    }
    if (r.done === true) {
      return 1;
    }
    const lc = l.value.codePointAt(0) ?? 0;
    const rc = r.value.codePointAt(0) ?? 0;
    if (lc !== rc) {
      return lc < rc ? -1 : 1;
    }
  }
}
