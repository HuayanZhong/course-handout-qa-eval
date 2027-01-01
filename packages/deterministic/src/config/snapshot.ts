/**
 * 默认配置快照（空配置 / 默认配置快照运行 —— AC-33）。
 * 默认值全部来自 `./retrieval.ts` / `./qa.ts`（单一来源）；固定 uuid 便于记录与 trace 引用。
 */

import { buildDefaultQaConfig } from "./qa.ts";
import { buildDefaultRetrievalConfig } from "./retrieval.ts";

/** 默认配置快照 id（workspace 生效快照缺失时使用的内置快照）。 */
export const DEFAULT_CONFIG_SNAPSHOT_ID = "00000000-0000-4000-8000-000000000001";

export interface DefaultConfigSnapshot {
  id: string;
  retrieval: Record<string, unknown>;
  qa: Record<string, unknown>;
}

export interface DefaultConfigSnapshotOverrides {
  retrieval?: Readonly<Record<string, unknown>> | null;
  qa?: Readonly<Record<string, unknown>> | null;
}

export function buildDefaultConfigSnapshot(
  overrides: DefaultConfigSnapshotOverrides = {},
): DefaultConfigSnapshot {
  return {
    id: DEFAULT_CONFIG_SNAPSHOT_ID,
    retrieval: buildDefaultRetrievalConfig(overrides.retrieval),
    qa: buildDefaultQaConfig(overrides.qa),
  };
}
