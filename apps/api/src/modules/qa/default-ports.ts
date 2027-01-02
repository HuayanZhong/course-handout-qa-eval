import { Injectable } from "@nestjs/common";

import { DEFAULT_CONFIG_SNAPSHOT_ID, buildDefaultConfigSnapshot } from "@handout/deterministic";

import type { RequestContext } from "../../access/request-context";
import type {
  ConfigSnapshotPort,
  ConfigSnapshotRecord,
  HandoutIndexStatus,
  HandoutStatusPort,
} from "./qa.ports";

const DEFAULT_CONFIG_SNAPSHOT = buildDefaultConfigSnapshot();

/** 构造内置默认配置快照记录（缺省快照 / 模块 6 未配置生效快照时共用）。 */
export function buildDefaultSnapshotRecord(workspaceId: string): ConfigSnapshotRecord {
  return {
    id: DEFAULT_CONFIG_SNAPSHOT.id,
    workspaceId,
    retrieval: DEFAULT_CONFIG_SNAPSHOT.retrieval,
    qa: DEFAULT_CONFIG_SNAPSHOT.qa,
  };
}

/**
 * 默认配置快照提供者：workspace 生效快照 / 显式快照由模块 6 `ConfigModule` 落库后替换本提供者；
 * 在模块 6 合入前，缺省请求使用内置默认快照（默认值单一来源 `@handout/deterministic/src/config/`，
 * 满足 AC-33 空配置 / 默认配置快照口径）；未知显式 `configSnapshotId` 返回 null → `FORBIDDEN`。
 */
@Injectable()
export class DefaultConfigSnapshotProvider implements ConfigSnapshotPort {
  async findEffective(ctx: RequestContext): Promise<ConfigSnapshotRecord> {
    return buildDefaultSnapshotRecord(ctx.workspaceId);
  }

  async findById(
    ctx: RequestContext,
    configSnapshotId: string,
  ): Promise<ConfigSnapshotRecord | null> {
    if (configSnapshotId !== DEFAULT_CONFIG_SNAPSHOT_ID) {
      return null;
    }
    return buildDefaultSnapshotRecord(ctx.workspaceId);
  }
}

/**
 * 默认讲义同步 / 索引状态提供者：讲义与 `chunk` 表归模块 2 / `SyncModule` / `IndexModule`；
 * 在同步索引表落库并接入本端口前，默认按「未同步」明确报 `HANDOUT_NOT_SYNCED`（不静默跳过，
 * 不返回「讲义未覆盖」冒充业务降级，AC-04）。单测 / 联调通过覆盖 `HANDOUT_STATUS_PORT` 注入夹具。
 */
@Injectable()
export class DefaultHandoutStatusProvider implements HandoutStatusPort {
  getHandoutIndexStatus(
    _ctx: RequestContext,
    _handoutVersionId: string,
  ): Promise<HandoutIndexStatus | null> {
    return Promise.resolve({
      synced: false,
      pendingIndexCount: 0,
      embeddingModelVersion: null,
      tokenizerVersion: null,
    });
  }
}
