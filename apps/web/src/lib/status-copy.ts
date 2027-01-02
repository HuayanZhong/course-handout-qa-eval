/**
 * 状态枚举 → 中文文案 / 语义色 / 图标（FOMA-33 计划 v2 §3.5.4：前端唯一映射处）。
 *
 * - 枚举值来自 `@handout/contracts`（`z.infer` 派生类型），不重复定义契约值；
 * - 未知枚举值统一返回「未知状态」（`UNKNOWN_STATUS_COPY`），不得按已知状态展示；
 * - 语义色只引用 `globals.css` 的 `--status-*` 主题变量（`StatusBadge` 负责落地），
 *   图标 + 文字 + 颜色三通道并行，不只靠颜色区分状态。
 */
import {
  Ban,
  CircleCheck,
  CircleDashed,
  CircleMinus,
  CircleQuestionMark,
  CircleSlash,
  CircleX,
  Clock,
  LoaderCircle,
  Play,
  ShieldAlert,
  TriangleAlert,
  UserCheck,
  UserRound,
  UserRoundX,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { REPORT_ERROR_TYPE_NAMES, REPORT_METRIC_NAMES } from "@handout/contracts";
import type {
  AuthSessionStatus,
  ErrorType,
  EvalBatchStatus,
  IndexStatus,
  MetricKey,
  Outcome,
  QuestionType,
  SupportLevel,
  SyncState,
  SyncToggleState,
  VersionStatus,
} from "@handout/contracts";

export type StatusTone = "neutral" | "info" | "success" | "warning" | "danger" | "muted";

export interface StatusCopy {
  label: string;
  tone: StatusTone;
  icon: LucideIcon;
}

export const UNKNOWN_STATUS_COPY: StatusCopy = {
  label: "未知状态",
  tone: "neutral",
  icon: CircleQuestionMark,
};

export const UNKNOWN_OUTCOME_COPY: StatusCopy = {
  label: "响应状态未知，请重试",
  tone: "danger",
  icon: TriangleAlert,
};

function lookupCopy<Value extends string>(
  map: Partial<Record<Value, StatusCopy>>,
  value: string | null | undefined,
  fallback: StatusCopy = UNKNOWN_STATUS_COPY,
): StatusCopy {
  if (value === null || value === undefined) {
    return fallback;
  }
  return Object.prototype.hasOwnProperty.call(map, value)
    ? (map[value as Value] ?? fallback)
    : fallback;
}

/** 解析状态（FOMA-30 `versionStatus`：字段名不是 `parseStatus`）。 */
export const VERSION_STATUS_COPY: Record<VersionStatus, StatusCopy> = {
  pending: { label: "待解析", tone: "muted", icon: CircleDashed },
  parsing: { label: "解析中", tone: "info", icon: LoaderCircle },
  succeeded: { label: "解析成功", tone: "success", icon: CircleCheck },
  failed: { label: "解析失败", tone: "danger", icon: CircleX },
  cancelled: { label: "已取消", tone: "neutral", icon: Ban },
};

/**
 * 同步状态（FOMA-37 A-1 单一来源六态：`not_synced` / `pending` / `syncing` / `synced` / `failed` / `stale`）。
 * `unknown` 已移出枚举（前端不可用由 `syncSwitchSnapshotSchema.availability` / `AppError` 表达）；
 * 未知运行期输入仍由 `lookupCopy` 回退 `UNKNOWN_STATUS_COPY`。
 */
export const SYNC_STATE_COPY: Record<SyncState, StatusCopy> = {
  not_synced: { label: "未同步", tone: "muted", icon: CircleDashed },
  pending: { label: "待同步", tone: "info", icon: Clock },
  syncing: { label: "同步中", tone: "info", icon: LoaderCircle },
  synced: { label: "已同步", tone: "success", icon: CircleCheck },
  failed: { label: "同步失败", tone: "danger", icon: CircleX },
  stale: { label: "同步已过期", tone: "warning", icon: TriangleAlert },
};

/**
 * 索引状态（FOMA-37 A-1 单一来源四值：`absent` / `pendingIndex` / `ready` / `failed`）。
 * `absent` 承接原「未建索引」文案（无活跃片段 / 未同步）；`failed` 为派生值（pendingIndex 且 index_error_code 非空）；
 * 不再保留 `not_indexed` / `unknown` 键；未知运行期输入回退 `UNKNOWN_STATUS_COPY`。
 */
export const INDEX_STATUS_COPY: Record<IndexStatus, StatusCopy> = {
  absent: { label: "未建索引", tone: "muted", icon: CircleMinus },
  pendingIndex: { label: "索引待建", tone: "info", icon: Clock },
  ready: { label: "索引就绪", tone: "success", icon: CircleCheck },
  failed: { label: "索引失败", tone: "danger", icon: CircleX },
};

/** 同步开关（本地）：`unknown` 含未接入 / 读取失败。 */
export const SYNC_TOGGLE_COPY: Record<SyncToggleState, StatusCopy> = {
  on: { label: "同步已开启", tone: "success", icon: CircleCheck },
  off: { label: "同步已关闭", tone: "neutral", icon: CircleSlash },
  unknown: { label: "状态未知（未接入）", tone: "warning", icon: ShieldAlert },
};

/** 账号会话状态（`GET /api/auth/session`）。 */
export const AUTH_SESSION_STATUS_COPY: Record<AuthSessionStatus, StatusCopy> = {
  authenticated: { label: "已登录", tone: "success", icon: UserCheck },
  anonymous: { label: "未登录", tone: "neutral", icon: UserRound },
  unavailable: { label: "状态未知", tone: "warning", icon: UserRoundX },
};

/** 评测批次状态（字段名统一 `status`；含 `partially_failed`）。 */
export const EVAL_BATCH_STATUS_COPY: Record<EvalBatchStatus, StatusCopy> = {
  queued: { label: "排队中", tone: "muted", icon: Clock },
  running: { label: "运行中", tone: "info", icon: Play },
  completed: { label: "已完成", tone: "success", icon: CircleCheck },
  partially_failed: { label: "部分失败", tone: "warning", icon: TriangleAlert },
  failed: { label: "失败", tone: "danger", icon: CircleX },
  cancelled: { label: "已取消", tone: "neutral", icon: Ban },
};

/** 引用支持度。 */
export const SUPPORT_LEVEL_COPY: Record<SupportLevel, StatusCopy> = {
  fully_supported: { label: "完全支持", tone: "success", icon: CircleCheck },
  partially_supported: { label: "部分支持", tone: "warning", icon: CircleMinus },
  not_supported: { label: "不支持", tone: "danger", icon: CircleX },
};

/** 错误类型五类（中文主名单一来源：契约 `REPORT_ERROR_TYPE_NAMES`）。 */
export const ERROR_TYPE_COPY: Record<ErrorType, StatusCopy> = {
  evidence_not_retrieved: {
    label: REPORT_ERROR_TYPE_NAMES.evidence_not_retrieved,
    tone: "danger",
    icon: CircleX,
  },
  retrieved_not_cited: {
    label: REPORT_ERROR_TYPE_NAMES.retrieved_not_cited,
    tone: "warning",
    icon: TriangleAlert,
  },
  wrong_page_citation: {
    label: REPORT_ERROR_TYPE_NAMES.wrong_page_citation,
    tone: "warning",
    icon: CircleQuestionMark,
  },
  cited_chunk_does_not_support: {
    label: REPORT_ERROR_TYPE_NAMES.cited_chunk_does_not_support,
    tone: "danger",
    icon: CircleX,
  },
  answer_omits_evidence: {
    label: REPORT_ERROR_TYPE_NAMES.answer_omits_evidence,
    tone: "warning",
    icon: TriangleAlert,
  },
};

/** 问题类型六类。 */
export const QUESTION_TYPE_COPY: Record<QuestionType, StatusCopy> = {
  factual_query: { label: "事实查询", tone: "info", icon: CircleQuestionMark },
  concept_definition: { label: "概念定义", tone: "info", icon: CircleQuestionMark },
  process_explanation: { label: "过程解释", tone: "info", icon: CircleQuestionMark },
  comparative_analysis: { label: "对比分析", tone: "info", icon: CircleQuestionMark },
  cross_chapter_synthesis: { label: "跨章节综合", tone: "info", icon: CircleQuestionMark },
  not_covered_by_handout: { label: "讲义未覆盖", tone: "warning", icon: TriangleAlert },
};

/** 报告 8 项指标（中文主名单一来源：契约 `REPORT_METRIC_NAMES`）。 */
export const METRIC_KEY_COPY: Record<MetricKey, StatusCopy> = {
  citation_precision: {
    label: REPORT_METRIC_NAMES.citation_precision,
    tone: "info",
    icon: CircleCheck,
  },
  citation_recall: { label: REPORT_METRIC_NAMES.citation_recall, tone: "info", icon: CircleCheck },
  citation_f1: { label: REPORT_METRIC_NAMES.citation_f1, tone: "info", icon: CircleCheck },
  support_rate: { label: REPORT_METRIC_NAMES.support_rate, tone: "success", icon: CircleCheck },
  unsupported_citation_rate: {
    label: REPORT_METRIC_NAMES.unsupported_citation_rate,
    tone: "danger",
    icon: CircleX,
  },
  retrieval_hit_rate: {
    label: REPORT_METRIC_NAMES.retrieval_hit_rate,
    tone: "info",
    icon: CircleCheck,
  },
  mrr: { label: REPORT_METRIC_NAMES.mrr, tone: "info", icon: CircleCheck },
  answer_faithfulness: {
    label: REPORT_METRIC_NAMES.answer_faithfulness,
    tone: "success",
    icon: CircleCheck,
  },
};

/**
 * 问答 `outcome` 四值：`answered` → 正常回答；其余三值 →「讲义未覆盖」；
 * 未知 / 缺失 → 异常状态「响应状态未知，请重试」（adapter 已将未知 outcome 判 `INVALID_RESPONSE`）。
 */
export const OUTCOME_COPY: Record<Outcome, StatusCopy> = {
  answered: { label: "已回答", tone: "success", icon: CircleCheck },
  no_retrieval: { label: "讲义未覆盖", tone: "warning", icon: TriangleAlert },
  citation_check_failed: { label: "讲义未覆盖", tone: "warning", icon: TriangleAlert },
  model_judged_not_covered: { label: "讲义未覆盖", tone: "warning", icon: TriangleAlert },
};

export function getVersionStatusCopy(value: string | null | undefined): StatusCopy {
  return lookupCopy(VERSION_STATUS_COPY, value);
}

export function getSyncStateCopy(value: string | null | undefined): StatusCopy {
  return lookupCopy(SYNC_STATE_COPY, value);
}

export function getIndexStatusCopy(value: string | null | undefined): StatusCopy {
  return lookupCopy(INDEX_STATUS_COPY, value);
}

export function getSyncToggleCopy(value: string | null | undefined): StatusCopy {
  return lookupCopy(SYNC_TOGGLE_COPY, value);
}

export function getAuthSessionStatusCopy(value: string | null | undefined): StatusCopy {
  return lookupCopy(AUTH_SESSION_STATUS_COPY, value);
}

export function getEvalBatchStatusCopy(value: string | null | undefined): StatusCopy {
  return lookupCopy(EVAL_BATCH_STATUS_COPY, value);
}

export function getSupportLevelCopy(value: string | null | undefined): StatusCopy {
  return lookupCopy(SUPPORT_LEVEL_COPY, value);
}

export function getErrorTypeCopy(value: string | null | undefined): StatusCopy {
  return lookupCopy(ERROR_TYPE_COPY, value);
}

export function getQuestionTypeCopy(value: string | null | undefined): StatusCopy {
  return lookupCopy(QUESTION_TYPE_COPY, value);
}

export function getMetricKeyCopy(value: string | null | undefined): StatusCopy {
  return lookupCopy(METRIC_KEY_COPY, value);
}

export function getOutcomeCopy(value: string | null | undefined): StatusCopy {
  return lookupCopy(OUTCOME_COPY, value, UNKNOWN_OUTCOME_COPY);
}
