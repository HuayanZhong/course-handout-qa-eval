import { z } from "zod";

import { chunkSchema } from "../chunk/chunk.ts";
import {
  chunkingMetaSchema,
  chunkingResultSchema,
  chunkingStatsSchema,
  chunkingStatusSchema,
  refineChunkBudget,
} from "../chunk/chunking-result.ts";
import { chunkingParamsInputSchema } from "../config/chunking.ts";
import { errorCodeSchema } from "../errors/codes.ts";
import { schemaVersionSchema, sha256HexSchema } from "../structure/primitives.ts";
import { ipcResultSchema } from "./result.ts";

/**
 * `chunk:*` 受控 IPC 通道契约（FOMA-31 计划 v2 §3.3；`chunk:progress` 提前为 P0）。
 *
 * - 全部请求 / 响应通道返回 `IpcResult<T>`；`chunk:progress` 为主 → 渲染事件流、不加信封。
 * - 全部入参 schema 显式 `.strict()`（拒绝未声明字段，如 `actorId`）。
 * - 进度载荷只含计数 / 阶段 / 状态 / 错误码，不含讲义正文或片段原文。
 */

export const CHUNK_IPC_CHANNELS = {
  start: "chunk:start",
  cancel: "chunk:cancel",
  progress: "chunk:progress",
  getResult: "chunk:getResult",
  getStatus: "chunk:getStatus",
  listChunks: "chunk:listChunks",
  getStats: "chunk:getStats",
} as const;
export type ChunkIpcChannel = (typeof CHUNK_IPC_CHANNELS)[keyof typeof CHUNK_IPC_CHANNELS];

// ---------------------------------------------------------------------------
// 入参（全部 .strict()）
// ---------------------------------------------------------------------------

/** 仅含 `handoutVersionId` 的通用入参基座（`.strict()`）。 */
const handoutVersionInputSchema = z
  .object({
    handoutVersionId: z.string().min(1),
  })
  .strict();
export type ChunkHandoutVersionInput = z.infer<typeof handoutVersionInputSchema>;

export const chunkStartInputSchema = z
  .object({
    ...handoutVersionInputSchema.shape,
    params: chunkingParamsInputSchema.optional(), // 语义校验交引擎（CHUNK_CONFIG_INVALID / CHUNK_OVERLAP_UNSUPPORTED）
    expectedStructureVersion: z.number().int().min(1).optional(),
    expectedContentHash: sha256HexSchema.optional(),
  })
  .strict();
export type ChunkStartInput = z.infer<typeof chunkStartInputSchema>;

export const chunkCancelInputSchema = handoutVersionInputSchema;
export type ChunkCancelInput = ChunkHandoutVersionInput;

export const chunkGetResultInputSchema = handoutVersionInputSchema;
export type ChunkGetResultInput = ChunkHandoutVersionInput;

export const chunkGetStatusInputSchema = handoutVersionInputSchema;
export type ChunkGetStatusInput = ChunkHandoutVersionInput;

export const chunkListChunksInputSchema = z
  .object({
    ...handoutVersionInputSchema.shape,
    chapterBoundaryNodeId: z.string().min(1).optional(), // "__unattached__" 含全部 unattached run
  })
  .strict();
export type ChunkListChunksInput = z.infer<typeof chunkListChunksInputSchema>;

export const chunkGetStatsInputSchema = handoutVersionInputSchema;
export type ChunkGetStatsInput = ChunkHandoutVersionInput;

// ---------------------------------------------------------------------------
// 出参 T（均作为 IpcResult<T> 的 T）
// ---------------------------------------------------------------------------

export const chunkStartResultSchema = z
  .object({
    jobId: z.string().min(1),
    status: z.literal("running"),
  })
  .strict();
export type ChunkStartResult = z.infer<typeof chunkStartResultSchema>;

export const chunkCancelResultSchema = z
  .object({
    cancelled: z.boolean(), // 取消不是错误；无进行中任务返回 false
  })
  .strict();
export type ChunkCancelResult = z.infer<typeof chunkCancelResultSchema>;

export const CHUNK_PROGRESS_STAGES = ["load", "split", "finalize"] as const;
export const CHUNK_PROGRESS_STATUSES = ["running", "succeeded", "failed", "cancelled"] as const;

/** `chunk:progress` 主 → 渲染事件载荷（不加 `IpcResult` 信封；仅主窗口主 frame；不含正文）。 */
export const chunkProgressEventSchema = z
  .object({
    schemaVersion: schemaVersionSchema,
    handoutVersionId: z.string().min(1),
    jobId: z.string().min(1),
    stage: z.enum(CHUNK_PROGRESS_STAGES),
    processedBoundaries: z.number().int().min(0),
    totalBoundaries: z.number().int().min(0),
    percent: z.number().min(0).max(100),
    status: z.enum(CHUNK_PROGRESS_STATUSES),
    errorCode: errorCodeSchema.optional(), // 仅 status='failed' 时必须给出
  })
  .strict()
  .superRefine((event, ctx) => {
    const addIssue = (path: (string | number)[], message: string) => {
      ctx.addIssue({ code: "custom", path, message });
    };
    if (event.processedBoundaries > event.totalBoundaries) {
      addIssue(["processedBoundaries"], "processedBoundaries must be <= totalBoundaries");
    }
    if (event.status === "failed" && event.errorCode === undefined) {
      addIssue(["errorCode"], "failed progress event must carry errorCode");
    } else if (event.status !== "failed" && event.errorCode !== undefined) {
      addIssue(["errorCode"], "errorCode is only allowed when status is failed");
    }
  });
export type ChunkProgressEvent = z.infer<typeof chunkProgressEventSchema>;

export const chunkListChunksResultSchema = z
  .object({
    meta: chunkingMetaSchema,
    chunks: z.array(chunkSchema), // 只读；按阅读顺序
  })
  .strict()
  .superRefine((result, ctx) => {
    const report = (path: (string | number)[], message: string) => {
      ctx.addIssue({ code: "custom", path, message });
    };
    if (result.chunks.length > result.meta.chunkCount) {
      report(["chunks"], "chunks.length must be <= meta.chunkCount");
    }
    result.chunks.forEach((chunk, index) => {
      const basePath = ["chunks", index];
      if (chunk.handoutVersionId !== result.meta.handoutVersionId) {
        report(
          [...basePath, "handoutVersionId"],
          "chunk handoutVersionId must equal meta.handoutVersionId",
        );
      }
      if (chunk.orderIndex > result.meta.chunkCount) {
        report([...basePath, "orderIndex"], "chunk orderIndex must be <= meta.chunkCount");
      }
      refineChunkBudget(chunk, result.meta.params, basePath, report);
      if (index > 0) {
        const prev = result.chunks[index - 1];
        if (prev !== undefined && chunk.orderIndex <= prev.orderIndex) {
          report([...basePath, "orderIndex"], "chunks must be ordered by ascending orderIndex");
        }
      }
    });
  });
export type ChunkListChunksResult = z.infer<typeof chunkListChunksResultSchema>;

export const chunkGetStatsResultSchema = z
  .object({
    meta: chunkingMetaSchema,
    stats: chunkingStatsSchema, // 来自引擎输出，不重算
  })
  .strict()
  .superRefine((result, ctx) => {
    if (result.stats.chunkCount !== result.meta.chunkCount) {
      ctx.addIssue({
        code: "custom",
        path: ["stats", "chunkCount"],
        message: "stats.chunkCount must equal meta.chunkCount",
      });
    }
  });
export type ChunkGetStatsResult = z.infer<typeof chunkGetStatsResultSchema>;

// ---------------------------------------------------------------------------
// 响应信封（IpcResult<T>）
// ---------------------------------------------------------------------------

export const chunkStartResponseSchema = ipcResultSchema(chunkStartResultSchema);
export const chunkCancelResponseSchema = ipcResultSchema(chunkCancelResultSchema);
export const chunkGetResultResponseSchema = ipcResultSchema(chunkingResultSchema);
export const chunkGetStatusResponseSchema = ipcResultSchema(chunkingStatusSchema);
export const chunkListChunksResponseSchema = ipcResultSchema(chunkListChunksResultSchema);
export const chunkGetStatsResponseSchema = ipcResultSchema(chunkGetStatsResultSchema);
