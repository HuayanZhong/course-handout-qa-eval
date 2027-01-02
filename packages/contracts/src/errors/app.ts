import { z } from "zod";

import { errorCodeSchema } from "./codes.ts";

/** 批次创建前校验缺失清单项（`AppError.detail.missing`）。 */
export const missingPrerequisiteSchema = z.object({
  handoutVersionId: z.string().min(1),
  handoutTitle: z.string().min(1).optional(),
  code: z.enum(["HANDOUT_NOT_SYNCED", "INDEX_NOT_READY"]),
});

export type MissingPrerequisite = z.infer<typeof missingPrerequisiteSchema>;

/**
 * 条目级问题清单项（`detail.issues[]`，FOMA-36：评测集导入 / 锚点校验 / 标注裁决导入 / 发布 /
 * 实验单变量校验共用）。**`.strict()`**，只含定位与分类：`row?`（1 起始物理起始行号，表头 = 1）/
 * `itemId?` / `ordinal?`（1 起始金标证据序号）/ `path?`（字段路径）/ `reasonCode`；
 * **不含**字段值、题面、标准答案、金标原文或任何正文。
 */
export const errorIssueSchema = z
  .object({
    row: z.number().int().min(1).optional(),
    itemId: z.string().min(1).optional(),
    ordinal: z.number().int().min(1).optional(),
    path: z.string().min(1).optional(),
    reasonCode: z.string().min(1),
  })
  .strict();

export type ErrorIssue = z.infer<typeof errorIssueSchema>;

/** 评测集 / 支持度标注导入与校验的条目级问题清单别名（与 `errorIssueSchema` 同一形状，`.strict()`）。 */
export const datasetIssueSchema = errorIssueSchema;
export type DatasetIssue = ErrorIssue;

/** 错误分类明细：仅分类码 / 字段路径 / 缺失清单 / 条目级问题清单，不含值、正文或绝对路径。 */
export const appErrorDetailSchema = z
  .object({
    /** 导入 / 解析细分分类（如 `UNSUPPORTED_FORMAT` / `SCANNED_PDF_NO_TEXT`）。 */
    errorType: z.string().min(1).optional(),
    /** 领域拒绝原因码（校正 / 删除 / 回退 / 节点不存在 / 提示词哈希漂移等）。 */
    reasonCode: z.string().min(1).optional(),
    /** 入参校验失败字段路径（不含值，避免回显正文）。 */
    field: z.string().min(1).optional(),
    /** 批次创建前校验缺失清单。 */
    missing: z.array(missingPrerequisiteSchema).optional(),
    /** 评测集导入 / 锚点校验 / 标注裁决 / 发布 / 实验单变量校验的条目级问题清单。 */
    issues: z.array(errorIssueSchema).optional(),
  })
  .strict();

export type AppErrorDetail = z.infer<typeof appErrorDetailSchema>;

/**
 * 统一错误信封（全仓唯一；`HandoutError` 已更名 `AppError`，不保留两套）。
 *
 * - `message` / `guidance` 为可读中文，不得含讲义正文、完整本地路径或密钥；
 * - `detail` 为单数（对齐 FOMA-30），`partial` 保留 FOMA-30 解析部分成功；
 * - `requestId` 在共享 `AppError` 中可选（桌面 IPC 本地错误可无），但**所有 HTTP 错误响应必须带 `requestId`**
 *   （NestJS 过滤 / BFF 生成并回填）；
 * - `retryable` 必填（由过滤器按 `ERROR_CODE_RETRYABLE` 填充）；
 * - 统一 wire 形状：HTTP 错误响应（NestJS 过滤器与 BFF 同源路由）均为 `{ error: AppError }`；
 *   桌面 IPC 为 `IpcResult<T>` 的 `{ ok: false, error: AppError }`。
 */
export const appErrorSchema = z.object({
  code: errorCodeSchema,
  message: z.string().min(1),
  guidance: z.string().min(1).optional(),
  retryable: z.boolean(),
  detail: appErrorDetailSchema.optional(),
  partial: z
    .object({
      pagesWithoutText: z.array(z.number().int().min(1)),
    })
    .nullable()
    .optional(),
  requestId: z.string().min(1).optional(),
});

export type AppError = z.infer<typeof appErrorSchema>;

/** HTTP 错误响应统一封套：`{ error: AppError }`（`.strict()` 拒绝旧 `{ code, message, requestId }` 扁平形状与多余字段）。 */
export const errorEnvelopeSchema = z
  .object({
    error: appErrorSchema,
  })
  .strict();

export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;

/**
 * 统一 IPC 结果封装：桌面端受控通道返回 `IpcResult<T>`；
 * 渲染端 adapter 负责解包（`ok:false` → 抛出 / 展示 `AppError`），不跨 IPC 抛裸 `Error`。
 */
export const ipcResultSchema = <T extends z.ZodType>(dataSchema: T) =>
  z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), data: dataSchema }),
    z.object({ ok: z.literal(false), error: appErrorSchema }),
  ]);

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: AppError };
