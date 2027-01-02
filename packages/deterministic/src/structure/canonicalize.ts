import { compareCodePoints } from "../text/code-point.ts";

/**
 * 确定性规范 JSON（`contentHash` 与模块 2 `chunkId` 共同依赖）。
 *
 * 规则（`structureRuleVersion v1` / `chunkid-v1`）：
 * - 对象键按 Unicode 码点序排序（`compareCodePoints`，非 UTF-16 默认序）；
 * - 数组保持原顺序；
 * - 对象中值为 `undefined` 的键省略（与 `JSON.stringify` 一致）；
 * - 仅接受 JSON 值：`null` / `boolean` / 有限 `number` / `string` / 数组 / 普通对象；
 *   其他类型（`undefined`、`bigint`、`symbol`、函数、`NaN` / `Infinity`、非普通对象）抛 `TypeError`；
 * - 字符串转义与 `JSON.stringify` 一致（控制字符 / 引号 / 反斜杠转义，非 ASCII 字符按字面输出）。
 *
 * 纯函数、零 I/O、不读时钟 / 随机 / 环境变量；相同输入输出逐字节一致。
 */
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
