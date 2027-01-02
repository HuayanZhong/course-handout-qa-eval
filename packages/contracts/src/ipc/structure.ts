import { z } from "zod";

import type { ZodError } from "zod";

import { appErrorSchema } from "../errors/app.ts";
import { CHUNK_IPC_CHANNELS } from "./chunk.ts";
import {
  correctionRecordSchema,
  handoutVersionSummarySchema,
  normalizedParagraphSequenceSchema,
  parseMetadataSchema,
  structureTreeSchema,
} from "../structure/index.ts";
import {
  documentFormatSchema,
  isoTimestampSchema,
  pageIndexKindSchema,
  schemaVersionSchema,
  sha256HexSchema,
} from "../structure/primitives.ts";

/** 新增 / 修订的受控 IPC 通道名（`<domain>:<verb>`；`app:info` 等既有通道见 `./app.ts`）。 */
export const HANDOUT_IPC_CHANNELS = {
  pickFile: "handout:pickFile",
  import: "handout:import",
  discardCandidate: "handout:discardCandidate",
  listVersions: "handout:listVersions",
  parseStart: "parse:start",
  parseCancel: "parse:cancel",
  parseProgress: "parse:progress",
  getTree: "structure:getTree",
  getParagraphs: "structure:getParagraphs",
  getMetadata: "structure:getMetadata",
  changeLevel: "structure:changeLevel",
  mergeNodes: "structure:mergeNodes",
  previewDelete: "structure:previewDelete",
  deleteHeaderFooter: "structure:deleteHeaderFooter",
  listCorrections: "structure:listCorrections",
  revert: "structure:revert",
  getHeaderFooterCandidates: "structure:getHeaderFooterCandidates",
  exportJson: "structure:exportJson",
  previewSource: "structure:previewSource",
} as const;

export type HandoutIpcChannel = (typeof HANDOUT_IPC_CHANNELS)[keyof typeof HANDOUT_IPC_CHANNELS];

/** 全部受控 IPC 通道名（含既有 `app:info`）；preload 白名单与主进程注册共用。 */
export const ALL_IPC_CHANNEL_NAMES = [
  "app:info",
  ...Object.values(HANDOUT_IPC_CHANNELS),
  ...Object.values(CHUNK_IPC_CHANNELS),
] as const;
export type AllIpcChannelName = (typeof ALL_IPC_CHANNEL_NAMES)[number];

// ---------------------------------------------------------------------------
// 入参（全部显式 .strict()，拒绝 actorId 等未声明字段；不接受渲染端路径）
// ---------------------------------------------------------------------------

export const pickFileInputSchema = z.void();
export type PickFileInput = z.infer<typeof pickFileInputSchema>;

export const importInputSchema = z
  .object({
    candidateId: z.string().min(1),
    title: z.string().min(1),
    /** 提供则必须已在 workspace-index 登记，否则 COURSE_NOT_FOUND。 */
    courseId: z.string().min(1).optional(),
    /** 未提供 courseId 时：按此（缺省 title）查找或创建默认课程。 */
    courseTitle: z.string().min(1).optional(),
    /** 提供则必须已登记且归属所选课程，否则 HANDOUT_NOT_FOUND。 */
    handoutId: z.string().min(1).optional(),
    /** 未提供 handoutId 时：按此（缺省 title）在该课程下查找或创建默认讲义。 */
    handoutTitle: z.string().min(1).optional(),
  })
  .strict();
export type ImportInput = z.infer<typeof importInputSchema>;

export const discardCandidateInputSchema = z
  .object({
    candidateId: z.string().min(1),
  })
  .strict();
export type DiscardCandidateInput = z.infer<typeof discardCandidateInputSchema>;

export const listVersionsInputSchema = z
  .object({
    courseId: z.string().min(1).optional(),
    handoutId: z.string().min(1).optional(),
  })
  .strict();
export type ListVersionsInput = z.infer<typeof listVersionsInputSchema>;

const handoutVersionOnlyInputSchema = z
  .object({
    handoutVersionId: z.string().min(1),
  })
  .strict();

export const parseStartInputSchema = handoutVersionOnlyInputSchema;
export type ParseStartInput = z.infer<typeof parseStartInputSchema>;

export const parseCancelInputSchema = handoutVersionOnlyInputSchema;
export type ParseCancelInput = z.infer<typeof parseCancelInputSchema>;

export const getTreeInputSchema = handoutVersionOnlyInputSchema;
export type GetTreeInput = z.infer<typeof getTreeInputSchema>;

export const getParagraphsInputSchema = handoutVersionOnlyInputSchema;
export type GetParagraphsInput = z.infer<typeof getParagraphsInputSchema>;

export const getMetadataInputSchema = handoutVersionOnlyInputSchema;
export type GetMetadataInput = z.infer<typeof getMetadataInputSchema>;

export const listCorrectionsInputSchema = handoutVersionOnlyInputSchema;
export type ListCorrectionsInput = z.infer<typeof listCorrectionsInputSchema>;

export const getHeaderFooterCandidatesInputSchema = handoutVersionOnlyInputSchema;
export type GetHeaderFooterCandidatesInput = z.infer<typeof getHeaderFooterCandidatesInputSchema>;

export const exportJsonInputSchema = handoutVersionOnlyInputSchema;
export type ExportJsonInput = z.infer<typeof exportJsonInputSchema>;

export const changeLevelInputSchema = z
  .object({
    handoutVersionId: z.string().min(1),
    expectedStructureVersion: z.number().int().min(1),
    nodeId: z.string().min(1),
    action: z.enum(["promote", "demote", "reparent"]),
    newParentId: z.string().min(1).optional(),
    insertIndex: z.number().int().min(0).optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.action === "reparent" && input.newParentId === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["newParentId"],
        message: "newParentId is required when action is reparent",
      });
    }
  });
export type ChangeLevelInput = z.infer<typeof changeLevelInputSchema>;

export const mergeNodesInputSchema = z
  .object({
    handoutVersionId: z.string().min(1),
    expectedStructureVersion: z.number().int().min(1),
    nodeIds: z.array(z.string().min(1)).min(2),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (new Set(input.nodeIds).size !== input.nodeIds.length) {
      ctx.addIssue({
        code: "custom",
        path: ["nodeIds"],
        message: "nodeIds must not contain duplicates",
      });
    }
  });
export type MergeNodesInput = z.infer<typeof mergeNodesInputSchema>;

type DeleteSelectionShape = {
  mode: "selected" | "repeated_text";
  nodeIds?: string[] | undefined;
};

function refineDeleteSelection(input: DeleteSelectionShape, ctx: z.RefinementCtx): void {
  if (input.mode === "selected") {
    if (input.nodeIds === undefined || input.nodeIds.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["nodeIds"],
        message: "nodeIds is required and must be non-empty when mode is selected",
      });
      return;
    }
  } else if (input.nodeIds !== undefined && input.nodeIds.length === 0) {
    ctx.addIssue({
      code: "custom",
      path: ["nodeIds"],
      message: "nodeIds must not be an empty array when provided for repeated_text",
    });
    return;
  }
  if (input.nodeIds !== undefined && new Set(input.nodeIds).size !== input.nodeIds.length) {
    ctx.addIssue({
      code: "custom",
      path: ["nodeIds"],
      message: "nodeIds must not contain duplicates",
    });
  }
}

export const previewDeleteInputSchema = z
  .object({
    handoutVersionId: z.string().min(1),
    mode: z.enum(["selected", "repeated_text"]),
    nodeIds: z.array(z.string().min(1)).optional(),
  })
  .strict()
  .superRefine(refineDeleteSelection);
export type PreviewDeleteInput = z.infer<typeof previewDeleteInputSchema>;

export const deleteHeaderFooterInputSchema = z
  .object({
    handoutVersionId: z.string().min(1),
    expectedStructureVersion: z.number().int().min(1),
    mode: z.enum(["selected", "repeated_text"]),
    nodeIds: z.array(z.string().min(1)).optional(),
  })
  .strict()
  .superRefine(refineDeleteSelection);
export type DeleteHeaderFooterInput = z.infer<typeof deleteHeaderFooterInputSchema>;

export const revertInputSchema = z
  .object({
    handoutVersionId: z.string().min(1),
    expectedStructureVersion: z.number().int().min(1),
    targetStructureVersion: z.number().int().min(1),
  })
  .strict();
export type RevertInput = z.infer<typeof revertInputSchema>;

export const previewSourceInputSchema = z
  .object({
    handoutVersionId: z.string().min(1),
    nodeId: z.string().min(1),
  })
  .strict();
export type PreviewSourceInput = z.infer<typeof previewSourceInputSchema>;

// ---------------------------------------------------------------------------
// 出参（均作为 IpcResult<T> 的 T）
// ---------------------------------------------------------------------------

export const pickFileResultSchema = z.object({
  candidateId: z.string().min(1),
  /** 仅 basename（不含目录 / 完整路径）。 */
  fileName: z.string().min(1),
  format: documentFormatSchema,
  sizeBytes: z.number().int().min(1),
  sha256: sha256HexSchema,
  duplicateOfVersionIds: z.array(z.string().min(1)),
});
export type PickFileResult = z.infer<typeof pickFileResultSchema>;

export const importResultSchema = z.object({
  schemaVersion: schemaVersionSchema,
  handoutVersionId: z.string().min(1),
  courseId: z.string().min(1),
  handoutId: z.string().min(1),
  title: z.string().min(1),
  metadata: parseMetadataSchema,
});
export type ImportResult = z.infer<typeof importResultSchema>;

export const discardCandidateResultSchema = z.object({
  discarded: z.boolean(),
});
export type DiscardCandidateResult = z.infer<typeof discardCandidateResultSchema>;

export const listVersionsResultSchema = z.object({
  schemaVersion: schemaVersionSchema,
  versions: z.array(handoutVersionSummarySchema),
});
export type ListVersionsResult = z.infer<typeof listVersionsResultSchema>;

export const parseStartResultSchema = z.object({
  schemaVersion: schemaVersionSchema,
  handoutVersionId: z.string().min(1),
  parseJobId: z.string().min(1),
  status: z.literal("running"),
});
export type ParseStartResult = z.infer<typeof parseStartResultSchema>;

export const parseCancelResultSchema = z.object({
  status: z.enum(["cancelled", "not_running"]),
});
export type ParseCancelResult = z.infer<typeof parseCancelResultSchema>;

export const correctionResultSchema = z.object({
  schemaVersion: schemaVersionSchema,
  handoutVersionId: z.string().min(1),
  structureVersion: z.number().int().min(1),
  tree: structureTreeSchema,
  sequence: normalizedParagraphSequenceSchema,
  correction: correctionRecordSchema,
});
export type CorrectionResult = z.infer<typeof correctionResultSchema>;

export const deletePreviewHitSchema = z.object({
  paragraphId: z.string().min(1),
  page: z.number().int().min(1),
  /** 最多 80 个字符，不进日志。 */
  textPreview: z.string().max(80),
  isHeaderFooterCandidate: z.boolean(),
  groupKey: z.string().min(1).nullable(),
});
export type DeletePreviewHit = z.infer<typeof deletePreviewHitSchema>;

export const deletePreviewResultSchema = z.object({
  schemaVersion: schemaVersionSchema,
  handoutVersionId: z.string().min(1),
  ruleVersion: z.string().min(1),
  hits: z.array(deletePreviewHitSchema),
  estimatedAffectedCount: z.number().int().min(0),
});
export type DeletePreviewResult = z.infer<typeof deletePreviewResultSchema>;

export const headerFooterCandidateReasonSchema = z.enum([
  "repeated_across_pages",
  "docx_header_footer_part",
  "pptx_master_placeholder",
]);
export type HeaderFooterCandidateReason = z.infer<typeof headerFooterCandidateReasonSchema>;

export const headerFooterCandidateGroupSchema = z
  .object({
    groupKey: z.string().min(1),
    normalizedTextPreview: z.string().max(80),
    paragraphIds: z.array(z.string().min(1)).min(1),
    pages: z.array(z.number().int().min(1)),
    reason: headerFooterCandidateReasonSchema,
    ruleVersion: z.string().min(1),
  })
  .superRefine((group, ctx) => {
    if (new Set(group.paragraphIds).size !== group.paragraphIds.length) {
      ctx.addIssue({
        code: "custom",
        path: ["paragraphIds"],
        message: "paragraphIds must not contain duplicates",
      });
    }
    for (let index = 1; index < group.pages.length; index += 1) {
      const previous = group.pages[index - 1];
      const current = group.pages[index];
      if (previous !== undefined && current !== undefined && current <= previous) {
        ctx.addIssue({
          code: "custom",
          path: ["pages", index],
          message: "pages must be strictly increasing",
        });
      }
    }
  });
export type HeaderFooterCandidateGroup = z.infer<typeof headerFooterCandidateGroupSchema>;

export const listCorrectionsResultSchema = z
  .object({
    schemaVersion: schemaVersionSchema,
    handoutVersionId: z.string().min(1),
    records: z.array(correctionRecordSchema),
  })
  .superRefine((result, ctx) => {
    for (let index = 1; index < result.records.length; index += 1) {
      const previous = result.records[index - 1];
      const current = result.records[index];
      if (previous === undefined || current === undefined) {
        continue;
      }
      if (current.afterStructureVersion <= previous.afterStructureVersion) {
        ctx.addIssue({
          code: "custom",
          path: ["records", index, "afterStructureVersion"],
          message: "records must be sorted by afterStructureVersion ascending",
        });
      }
    }
  });
export type ListCorrectionsResult = z.infer<typeof listCorrectionsResultSchema>;

export const revertResultSchema = correctionResultSchema;
export type RevertResult = z.infer<typeof revertResultSchema>;

export const listHeaderFooterCandidatesResultSchema = z.object({
  schemaVersion: schemaVersionSchema,
  ruleVersion: z.string().min(1),
  groups: z.array(headerFooterCandidateGroupSchema),
});
export type ListHeaderFooterCandidatesResult = z.infer<
  typeof listHeaderFooterCandidatesResultSchema
>;

export const exportJsonResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("exported"), fileName: z.string().min(1) }),
  z.object({ status: z.literal("cancelled") }),
]);
export type ExportJsonResult = z.infer<typeof exportJsonResultSchema>;

/** 结构导出载荷（单文件 JSON：`handout-structure-export.json`，写入前经本 schema 校验）。 */
export const structureExportBundleSchema = z
  .object({
    schemaVersion: schemaVersionSchema,
    exportKind: z.literal("structure_export"),
    exportedAt: isoTimestampSchema,
    tree: structureTreeSchema,
    sequence: normalizedParagraphSequenceSchema,
    metadata: parseMetadataSchema,
  })
  .superRefine((bundle, ctx) => {
    const { tree, sequence, metadata } = bundle;
    if (metadata.versionStatus !== "succeeded") {
      ctx.addIssue({
        code: "custom",
        path: ["metadata", "versionStatus"],
        message: "structure export requires a succeeded metadata",
      });
    }
    if (
      tree.handoutVersionId !== sequence.handoutVersionId ||
      tree.handoutVersionId !== metadata.handoutVersionId
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["handoutVersionId"],
        message: "tree / sequence / metadata handoutVersionId must match",
      });
    }
    if (tree.structureVersion !== sequence.structureVersion) {
      ctx.addIssue({
        code: "custom",
        path: ["sequence", "structureVersion"],
        message: "tree and sequence structureVersion must match",
      });
    }
    if (metadata.structureVersion !== null && metadata.structureVersion !== tree.structureVersion) {
      ctx.addIssue({
        code: "custom",
        path: ["metadata", "structureVersion"],
        message: "metadata structureVersion must match tree structureVersion",
      });
    }
    if (tree.totalPages !== sequence.totalPages || tree.totalPages !== metadata.totalPages) {
      ctx.addIssue({
        code: "custom",
        path: ["totalPages"],
        message: "tree / sequence / metadata totalPages must match",
      });
    }
    if (
      tree.pageIndexKind !== sequence.pageIndexKind ||
      tree.pageIndexKind !== metadata.pageIndexKind
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["pageIndexKind"],
        message: "tree / sequence / metadata pageIndexKind must match",
      });
    }
  });
export type StructureExportBundle = z.infer<typeof structureExportBundleSchema>;

export const previewSourceResultSchema = z
  .object({
    schemaVersion: schemaVersionSchema,
    handoutVersionId: z.string().min(1),
    nodeId: z.string().min(1),
    status: z.enum(["opened", "opened_degraded"]),
    pageIndexKind: pageIndexKindSchema,
    pageStart: z.number().int().min(1),
    pageEnd: z.number().int().min(1),
    /** DOCX 逻辑页无法映射 Word 物理页时为 true。 */
    degraded: z.boolean(),
    /** 降级时必填（如 DOCX 逻辑页提示）。 */
    notice: z.string().min(1).nullable(),
  })
  .superRefine((result, ctx) => {
    if (result.pageEnd < result.pageStart) {
      ctx.addIssue({
        code: "custom",
        path: ["pageEnd"],
        message: "pageEnd must be greater than or equal to pageStart",
      });
    }
    if (result.degraded !== (result.status === "opened_degraded")) {
      ctx.addIssue({
        code: "custom",
        path: ["degraded"],
        message: "degraded must be true exactly when status is opened_degraded",
      });
    }
    if (result.degraded && result.notice === null) {
      ctx.addIssue({
        code: "custom",
        path: ["notice"],
        message: "degraded preview requires a non-null notice",
      });
    }
    if (result.pageIndexKind === "docx_logical_page" && !result.degraded) {
      ctx.addIssue({
        code: "custom",
        path: ["status"],
        message: "DOCX logical page preview must be opened_degraded",
      });
    }
  });
export type PreviewSourceResult = z.infer<typeof previewSourceResultSchema>;

export const parseProgressStageSchema = z.enum([
  "queued",
  "extracting",
  "structuring",
  "persisting",
  "done",
  "failed",
  "cancelled",
]);
export type ParseProgressStage = z.infer<typeof parseProgressStageSchema>;

/** 主 → 渲染进度事件（不加 IpcResult 信封，仅含计数 / 阶段 / 状态 / 错误码，不含正文）。 */
export const parseProgressEventSchema = z
  .object({
    schemaVersion: schemaVersionSchema,
    handoutVersionId: z.string().min(1),
    parseJobId: z.string().min(1),
    stage: parseProgressStageSchema,
    processed: z.number().int().min(0),
    total: z.number().int().min(0),
    percent: z.number().min(0).max(100).nullable(),
    status: z.enum(["running", "succeeded", "failed", "cancelled"]),
    error: appErrorSchema.nullable(),
  })
  .superRefine((event, ctx) => {
    if (event.total === 0) {
      if (event.percent !== null) {
        ctx.addIssue({
          code: "custom",
          path: ["percent"],
          message: "percent must be null when total is 0",
        });
      }
      return;
    }
    if (event.percent === null) {
      ctx.addIssue({
        code: "custom",
        path: ["percent"],
        message: "percent must be a number when total is greater than 0",
      });
    }
    if (event.processed > event.total) {
      ctx.addIssue({
        code: "custom",
        path: ["processed"],
        message: "processed must not exceed total",
      });
    }
  });
export type ParseProgressEvent = z.infer<typeof parseProgressEventSchema>;

/** 入参校验错误辅助：仅返回字段路径，不回显入参正文（T3 / T4 使用）。 */
export function collectInvalidFieldPaths(error: ZodError): string[] {
  return error.issues.map((issue) => issue.path.map(String).join("."));
}
