/**
 * 配置快照确定性比对 `diffConfigSnapshots`（FOMA-36 v3.1 §2.2 / AC-15，纯确定性、零 I/O）。
 *
 * - **只比较 `config` 四分组**（`split` / `retrieval` / `qa` / `evaluation`），不含服务端派生的
 *   `promptBindings`（`contentHash` 仍覆盖 bindings）；
 * - 递归比较对象叶子：缺键 → `added` / `removed`；值不同（含数组 / 原始值）→ `changed`；
 * - 输出按 `path` 码点序稳定排序；`path` 为点号分隔路径（如 `retrieval.rerankEnabled`、
 *   `split.maxChars`、`qa.promptVersion`、`evaluation.confidenceLevel`）；
 * - 相同内容返回空差异；不依赖键序 / 时钟 / 随机数；不调用模型。
 */

import type { ConfigSnapshotDiffEntry, ConfigSnapshotDiffKind } from "@handout/contracts";

import { canonicalJson } from "../structure/canonicalize.ts";
import { compareCodePoints } from "../text/code-point.ts";

export type ConfigDiffKind = ConfigSnapshotDiffKind;
export type ConfigDiffEntry = ConfigSnapshotDiffEntry;

/** `diffConfigSnapshots` 输入最小形状（消费契约快照内容，只读取 `config`）。 */
export interface ConfigSnapshotDiffInput {
  readonly config: unknown;
}

type PlainRecord = Record<string, unknown>;

function isPlainRecord(value: unknown): value is PlainRecord {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function joinPath(parent: string, key: string): string {
  return parent.length === 0 ? key : `${parent}.${key}`;
}

function sameValue(left: unknown, right: unknown): boolean {
  try {
    return canonicalJson(left) === canonicalJson(right);
  } catch {
    // 非 JSON 值（理论上不会出现于配置快照）：退化为严格相等比较。
    return left === right;
  }
}

function diffValues(before: unknown, after: unknown, path: string, out: ConfigDiffEntry[]): void {
  if (isPlainRecord(before) && isPlainRecord(after)) {
    const keys = new Set<string>([...Object.keys(before), ...Object.keys(after)]);
    for (const key of keys) {
      const childPath = joinPath(path, key);
      const hasBefore = Object.hasOwn(before, key) && before[key] !== undefined;
      const hasAfter = Object.hasOwn(after, key) && after[key] !== undefined;
      if (!hasBefore && !hasAfter) {
        continue;
      }
      if (hasBefore && !hasAfter) {
        out.push({ path: childPath, kind: "removed", before: before[key] });
      } else if (!hasBefore && hasAfter) {
        out.push({ path: childPath, kind: "added", after: after[key] });
      } else {
        diffValues(before[key], after[key], childPath, out);
      }
    }
    return;
  }
  if (!sameValue(before, after)) {
    out.push({ path, kind: "changed", before, after });
  }
}

/**
 * 确定性比对两份配置快照内容的 `config` 四组（忽略 `promptBindings` 与任何元数据）。
 * 输出按 `path` 码点序稳定排序；相同内容返回空数组。
 */
export function diffConfigSnapshots(
  a: ConfigSnapshotDiffInput,
  b: ConfigSnapshotDiffInput,
): ConfigDiffEntry[] {
  const out: ConfigDiffEntry[] = [];
  diffValues(a.config ?? {}, b.config ?? {}, "", out);
  return out.toSorted((left, right) => compareCodePoints(left.path, right.path));
}
