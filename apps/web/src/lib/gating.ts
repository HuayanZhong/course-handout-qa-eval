/**
 * 展示层门控规则（FOMA-33 计划 v2 §3.4 / §3.6）。
 *
 * 纯前端展示门控：不替代后端校验，不重算确定性算法，只把「同步开关 / 在线 / 会话 / 版本同步与索引状态」
 * 映射为禁用原因与统一文案 / 下一步入口，供问答、评测、报告、知识库视图共用。
 */
import { ERROR_CODE_DEFAULT_MESSAGES } from "@handout/contracts";
import type { AuthSession, HandoutSyncStatus, SyncToggleState } from "@handout/contracts";

export interface SyncSwitchView {
  switch: SyncToggleState;
  availability: "available" | "not_connected" | "read_failed";
}

export interface CloudGateInput {
  online: boolean;
  sync: SyncSwitchView;
  session: Pick<AuthSession, "status">;
}

export type CloudGateReason = "SYNC_OFF" | "SYNC_UNKNOWN" | "OFFLINE" | "NOT_LOGGED_IN";
export type QaGateReason = CloudGateReason | "HANDOUT_NOT_SYNCED" | "INDEX_NOT_READY";

export interface GateNextAction {
  label: string;
  href: string;
}

export interface GateDenied<Reason extends string> {
  allowed: false;
  reason: Reason;
  message: string;
  nextAction: GateNextAction;
}

export type GateResult<Reason extends string = never> = { allowed: true } | GateDenied<Reason>;

const SETTINGS_ACTION: GateNextAction = { label: "前往设置", href: "/settings" };
const LOGIN_ACTION: GateNextAction = { label: "前往登录", href: "/login" };
const KNOWLEDGE_BASE_ACTION: GateNextAction = { label: "查看知识库状态", href: "/knowledge-base" };

function deny<Reason extends string>(
  reason: Reason,
  message: string,
  nextAction: GateNextAction,
): GateDenied<Reason> {
  return { allowed: false, reason, message, nextAction };
}

/**
 * 云端能力门控（问答 / 评测 / 报告 / 知识库云端状态共用）：
 * `sync.availability === "available" && sync.switch === "on" && online && session.status === "authenticated"`。
 * 不满足时返回禁用原因与统一文案（计划 v2 §3.6 门控表），调用方据此禁用入口并保证零业务请求。
 */
export function evaluateCloudGate(input: CloudGateInput): GateResult<CloudGateReason> {
  if (input.sync.availability !== "available" || input.sync.switch === "unknown") {
    return deny("SYNC_UNKNOWN", "同步状态未知（未接入）", SETTINGS_ACTION);
  }
  if (input.sync.switch === "off") {
    return deny("SYNC_OFF", "同步已关闭：需开启同步并联网", SETTINGS_ACTION);
  }
  if (!input.online) {
    return deny("OFFLINE", "当前离线：需开启同步并联网", SETTINGS_ACTION);
  }
  if (input.session.status !== "authenticated") {
    return deny("NOT_LOGGED_IN", "请先登录后使用", LOGIN_ACTION);
  }
  return { allowed: true };
}

/**
 * 问答 / 评测创建在云端门控之外还需版本已同步且索引就绪（`syncState === "synced" && indexStatus === "ready"`）。
 * `syncStatus` 缺失（例如 `sync:getVersionStatus` 未接入）按未就绪口径处理，不猜测为就绪。
 */
export function evaluateQaGate(
  input: CloudGateInput,
  syncStatus: Pick<HandoutSyncStatus, "syncState" | "indexStatus"> | null | undefined,
): GateResult<QaGateReason> {
  const cloud = evaluateCloudGate(input);
  if (!cloud.allowed) {
    return cloud;
  }
  if (syncStatus === null || syncStatus === undefined || syncStatus.syncState !== "synced") {
    return deny(
      "HANDOUT_NOT_SYNCED",
      ERROR_CODE_DEFAULT_MESSAGES.HANDOUT_NOT_SYNCED,
      KNOWLEDGE_BASE_ACTION,
    );
  }
  if (syncStatus.indexStatus !== "ready") {
    return deny(
      "INDEX_NOT_READY",
      ERROR_CODE_DEFAULT_MESSAGES.INDEX_NOT_READY,
      KNOWLEDGE_BASE_ACTION,
    );
  }
  return { allowed: true };
}

/** 知识库视图是否可读取云端状态（本地能力始终可用；云端状态需通过云端门控：同步开启、在线且已登录）。 */
export function canReadCloudKnowledgeBaseStatus(input: CloudGateInput): boolean {
  return evaluateCloudGate(input).allowed;
}
