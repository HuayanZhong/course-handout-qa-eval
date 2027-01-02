/**
 * 确定性规范 JSON 与码点比较器（单一来源，FOMA-37 架构师裁决 B-2）。
 *
 * - `packages/contracts` 为唯一实现；`@handout/deterministic` 的 `canonicalJson` /
 *   `compareCodePoints` 改为从本包 re-export（保持既有导出与测试不变，避免两处漂移）。
 * - 对象键按 Unicode 码点序排序（`compareCodePoints`，非 UTF-16 默认序）；数组保持原顺序；
 *   对象中值为 `undefined` 的键省略；仅接受 JSON 值；字符串转义与 `JSON.stringify` 一致。
 * - 纯函数、零 I/O、不读时钟 / 随机 / 环境变量。
 */

/** 按 Unicode 码点序比较两个字符串（逐码点比较码点数值，前缀短者小）。 */
export function compareCodePoints(left: string, right: string): number {
  const leftIterator = left[Symbol.iterator]();
  const rightIterator = right[Symbol.iterator]();
  for (;;) {
    const leftNext = leftIterator.next();
    const rightNext = rightIterator.next();
    if (leftNext.done === true && rightNext.done === true) {
      return 0;
    }
    if (leftNext.done === true) {
      return -1;
    }
    if (rightNext.done === true) {
      return 1;
    }
    const leftCodePoint = leftNext.value.codePointAt(0) ?? 0;
    const rightCodePoint = rightNext.value.codePointAt(0) ?? 0;
    if (leftCodePoint !== rightCodePoint) {
      return leftCodePoint < rightCodePoint ? -1 : 1;
    }
  }
}

/** 确定性规范 JSON（`contentHash` / `chunkId` / `payload_hash` 共用单一实现）。 */
export function canonicalJson(value: unknown): string {
  if (value === null) {
    return "null";
  }
  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) {
        throw new TypeError("canonicalJson: non-finite number is not a JSON value");
      }
      return JSON.stringify(value);
    case "string":
      return JSON.stringify(value);
    case "undefined":
      throw new TypeError("canonicalJson: undefined is not a JSON value");
    case "bigint":
    case "symbol":
    case "function":
      throw new TypeError(`canonicalJson: ${typeof value} is not a JSON value`);
    case "object":
      break;
  }
  if (Array.isArray(value)) {
    const items: string[] = [];
    for (let index = 0; index < value.length; index += 1) {
      const item: unknown = value[index];
      if (item === undefined) {
        throw new TypeError("canonicalJson: undefined array element is not a JSON value");
      }
      items.push(canonicalJson(item));
    }
    return `[${items.join(",")}]`;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError("canonicalJson: only plain objects are supported");
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .toSorted(compareCodePoints);
  const entries = keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
  return `{${entries.join(",")}}`;
}
