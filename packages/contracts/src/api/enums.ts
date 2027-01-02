import { z } from "zod";

/**
 * BFF / 前端消费契约的公共枚举（沿用 glossary 稳定标识；中文文案唯一映射在 `apps/web/src/lib/status-copy.ts`）。
 * `outcome` 复用 `errors/outcome.ts`，不在此重复定义。
 */

/** 同步开关（本地）：`unknown` = 未接入 / 读取失败，按关闭口径门控。 */
export const syncToggleStateSchema = z.enum(["on", "off", "unknown"]);
export type SyncToggleState = z.infer<typeof syncToggleStateSchema>;

/** 讲义版本同步状态（冻结）。 */
export const syncStateSchema = z.enum(["not_synced", "pending", "synced", "failed", "unknown"]);
export type SyncState = z.infer<typeof syncStateSchema>;

/** 讲义版本索引状态（`pendingIndex` / `ready` 沿用 glossary）。 */
export const indexStatusSchema = z.enum([
  "not_indexed",
  "pendingIndex",
  "ready",
  "failed",
  "unknown",
]);
export type IndexStatus = z.infer<typeof indexStatusSchema>;

/**
 * 讲义版本同步 / 索引状态（HTTP `KbCloudStatus` 与 IPC `VersionSyncStatus` 共用的基础形状；
 * `KbCloudStatus` 仅增量 `updatedAt?`）。
 */
export const handoutSyncStatusSchema = z.object({
  handoutVersionId: z.string().min(1),
  syncState: syncStateSchema,
  indexStatus: indexStatusSchema,
});
export type HandoutSyncStatus = z.infer<typeof handoutSyncStatusSchema>;

/** 评测批次状态（字段名统一为 `status`，非 `state`）。 */
export const evalBatchStatusSchema = z.enum([
  "queued",
  "running",
  "completed",
  "failed",
  "cancelled",
]);
export type EvalBatchStatus = z.infer<typeof evalBatchStatusSchema>;

/** 引用支持度。 */
export const supportLevelSchema = z.enum([
  "fully_supported",
  "partially_supported",
  "not_supported",
]);
export type SupportLevel = z.infer<typeof supportLevelSchema>;

/** 错误类型五类。 */
export const errorTypeSchema = z.enum([
  "evidence_not_retrieved",
  "retrieved_not_cited",
  "wrong_page_citation",
  "cited_chunk_does_not_support",
  "answer_omits_evidence",
]);
export type ErrorType = z.infer<typeof errorTypeSchema>;

/** 问题类型六类。 */
export const questionTypeSchema = z.enum([
  "factual_query",
  "concept_definition",
  "process_explanation",
  "comparative_analysis",
  "cross_chapter_synthesis",
  "not_covered_by_handout",
]);
export type QuestionType = z.infer<typeof questionTypeSchema>;

/** 报告 8 项指标。 */
export const metricKeySchema = z.enum([
  "citation_precision",
  "citation_recall",
  "citation_f1",
  "support_rate",
  "unsupported_citation_rate",
  "retrieval_hit_rate",
  "mrr",
  "answer_faithfulness",
]);
export type MetricKey = z.infer<typeof metricKeySchema>;

/** 报告维度五类。 */
export const dimensionSchema = z.enum([
  "course",
  "handout",
  "chapter",
  "question_type",
  "eval_batch",
]);
export type Dimension = z.infer<typeof dimensionSchema>;
