import { z } from "zod";

import { pageIndexKindSchema, schemaVersionSchema } from "../structure/primitives.ts";

/**
 * `source:locate`：原文定位（与 FOMA-30 `structure:previewSource` 共享同一主进程定位服务，
 * 同一 `pageIndexKind`、DOCX 逻辑页降级、原件缺失判定）。
 *
 * 坐标口径：`charStart` / `charEnd` 为相对该讲义版本 `normalizedBodyText` 的 Unicode 码点偏移、
 * 左闭右开；`page` 语义随 `pageIndexKind`（`docx_logical_page` 不是 Word 物理页）。
 */
export const SOURCE_IPC_CHANNELS = {
  locate: "source:locate",
} as const;

export type SourceIpcChannel = (typeof SOURCE_IPC_CHANNELS)[keyof typeof SOURCE_IPC_CHANNELS];

export const sourceLocateInputSchema = z
  .object({
    handoutVersionId: z.string().min(1),
    page: z.number().int().min(1), // 随 pageIndexKind
    charStart: z.number().int().min(0).optional(), // Unicode 码点，左闭右开
    charEnd: z.number().int().min(1).optional(),
    quotedText: z.string().min(1).optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    if ((input.charStart === undefined) !== (input.charEnd === undefined)) {
      ctx.addIssue({
        code: "custom",
        path: ["charStart"],
        message: "charStart and charEnd must be provided together",
      });
      return;
    }
    if (
      input.charStart !== undefined &&
      input.charEnd !== undefined &&
      input.charEnd <= input.charStart
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["charEnd"],
        message: "charEnd must be greater than charStart",
      });
    }
  });
export type SourceLocateInput = z.infer<typeof sourceLocateInputSchema>;

/**
 * 四状态：
 * - `located`：已定位；
 * - `located_degraded`（+ `notice`，如 DOCX 逻辑页无法映射物理页）：界面统一 R4 文案
 *   「未在本地原件中定位（降级展示）」，不得展示「已定位 / 已核对」；
 * - `source_missing` / `locate_failed`：**预期 R4 降级**，以 `IpcResult` 的 `ok: true` 结果状态表达
 *   （避免前端把降级当报错）。
 */
export const SOURCE_LOCATE_STATUSES = [
  "located",
  "located_degraded",
  "source_missing",
  "locate_failed",
] as const;

export const sourceLocateStatusSchema = z.enum(SOURCE_LOCATE_STATUSES);
export type SourceLocateStatus = z.infer<typeof sourceLocateStatusSchema>;

export const sourceLocateResultSchema = z
  .object({
    schemaVersion: schemaVersionSchema,
    handoutVersionId: z.string().min(1),
    status: sourceLocateStatusSchema,
    pageIndexKind: pageIndexKindSchema,
    page: z.number().int().min(1),
    notice: z.string().min(1).optional(),
  })
  .superRefine((result, ctx) => {
    if (result.status === "located_degraded" && result.notice === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["notice"],
        message: "located_degraded requires notice",
      });
    }
    // 与 FOMA-30 `structure:previewSource` 同一降级规则：DOCX 逻辑页不得报告为已定位（必须 R4 降级文案）
    if (result.pageIndexKind === "docx_logical_page" && result.status === "located") {
      ctx.addIssue({
        code: "custom",
        path: ["status"],
        message: "docx_logical_page must not report status located (use located_degraded + notice)",
      });
    }
  });
export type SourceLocateResult = z.infer<typeof sourceLocateResultSchema>;
