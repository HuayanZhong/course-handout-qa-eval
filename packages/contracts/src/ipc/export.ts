import { z } from "zod";

import { reportFiltersSchema } from "../api/report.ts";

/**
 * `export:printToPdf`：经主进程隐藏窗口打印本机 BFF 报告页为 PDF（P1）。
 *
 * 安全约束（§3.3 末条）：
 * - 入参**仅** `{ batchId, filters?, suggestedFileName? }`（`.strict()` 拒绝 URL / HTML 等未声明字段）；
 * - `suggestedFileName` 由主进程只取 basename 并清理路径分隔符；
 * - 主进程**自行构造**本机 BFF 报告页 URL，不接受渲染端 URL / HTML；
 * - 打印用隐藏窗口复用同一 Electron session（只对已通过门控的报告页打印）；
 * - 未接入返回 `NOT_IMPLEMENTED` / `EXPORT_UNAVAILABLE`；返回 `fileName` 仅为展示名，不含完整路径。
 */
export const EXPORT_IPC_CHANNELS = {
  printToPdf: "export:printToPdf",
} as const;

export type ExportIpcChannel = (typeof EXPORT_IPC_CHANNELS)[keyof typeof EXPORT_IPC_CHANNELS];

export const exportPrintToPdfInputSchema = z
  .object({
    batchId: z.string().min(1),
    filters: reportFiltersSchema.optional(),
    suggestedFileName: z.string().min(1).max(255).optional(), // 仅建议名；主进程取 basename
  })
  .strict();
export type ExportPrintToPdfInput = z.infer<typeof exportPrintToPdfInputSchema>;

const hasControlChar = (value: string): boolean =>
  Array.from(value).some((char) => {
    const code = char.codePointAt(0) ?? 0;
    return code < 0x20 || code === 0x7f;
  });

/** 展示名：不含路径分隔符 / 盘符前缀 / 控制字符 / 末尾点或空格，且不得为 `.` / `..`。 */
const displayFileNameSchema = z
  .string()
  .min(1)
  .refine(
    (name) =>
      !/[\\/]/.test(name) &&
      !/^[A-Za-z]:/.test(name) &&
      !hasControlChar(name) &&
      !/[. ]$/.test(name),
    {
      message: "fileName must be a display name without path separators or drive prefix",
    },
  );

/** 取消不是错误（`status: "cancelled"`）。 */
export const exportPrintToPdfResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("saved"), fileName: displayFileNameSchema }),
  z.object({ status: z.literal("cancelled"), fileName: displayFileNameSchema.optional() }),
]);
export type ExportPrintToPdfResult = z.infer<typeof exportPrintToPdfResultSchema>;
