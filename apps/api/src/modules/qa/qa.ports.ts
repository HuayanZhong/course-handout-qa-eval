import type { QaRecord, QaRecordsQuery } from "@handout/contracts";

import type { RequestContext } from "../../access/request-context";
import type {
  FailureTraceInput,
  QaPersistenceContext,
  SaveQaOutcomeInput,
  SavedQaOutcome,
} from "../../database/qa-persistence.service";

/**
 * 问答持久化端口（与 `QaPersistenceService` 结构兼容，架构师 T7 接入与持久化对齐）：
 * - `saveOutcome`：同事务写 `qa_record` + `validation_record`（1—1）+ `biz_trace`；
 * - `saveFailureTrace`：失败路径只写脱敏 `biz_trace`，不写问答 / 校验记录；
 * - `listOnlineRecords`：按讲义版本列出当前 workspace 的在线问答记录（安全投影）。
 */
export const QA_PERSISTENCE = "HANDOUT_QA_PERSISTENCE";

export interface QaPersistencePort {
  saveOutcome(ctx: QaPersistenceContext, input: SaveQaOutcomeInput): Promise<SavedQaOutcome>;
  saveFailureTrace(ctx: QaPersistenceContext, input: FailureTraceInput): Promise<unknown>;
  listOnlineRecords(ctx: QaPersistenceContext, query: QaRecordsQuery): Promise<QaRecord[]>;
}

/** 配置快照（`retrieval` / `qa` 两组；完整快照其余分组由模块 6 组装）。 */
export interface ConfigSnapshotRecord {
  id: string;
  workspaceId: string;
  retrieval: Record<string, unknown>;
  qa: Record<string, unknown>;
}

export const CONFIG_SNAPSHOT_PORT = "HANDOUT_CONFIG_SNAPSHOT_PORT";

export interface ConfigSnapshotPort {
  /** 缺省取 workspace 生效快照；无生效快照时由实现回退到默认快照。 */
  findEffective(ctx: RequestContext): Promise<ConfigSnapshotRecord | null>;
  /** 显式 `configSnapshotId`：不存在或不属于当前 workspace 返回 null（→ FORBIDDEN）。 */
  findById(ctx: RequestContext, configSnapshotId: string): Promise<ConfigSnapshotRecord | null>;
}

export interface HandoutIndexStatus {
  synced: boolean;
  pendingIndexCount: number;
  embeddingModelVersion: string | null;
  tokenizerVersion: string | null;
}

export const HANDOUT_STATUS_PORT = "HANDOUT_HANDOUT_STATUS_PORT";

export interface HandoutStatusPort {
  /** 讲义版本不存在 / 不属于当前 workspace 返回 null（→ FORBIDDEN）。 */
  getHandoutIndexStatus(
    ctx: RequestContext,
    handoutVersionId: string,
  ): Promise<HandoutIndexStatus | null>;
}
