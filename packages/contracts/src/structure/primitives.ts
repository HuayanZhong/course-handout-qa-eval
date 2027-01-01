import { z } from "zod";

/**
 * `@handout/contracts` 结构 / 段落契约共享基础类型（计划 v3 §二）。
 *
 * 字符偏移统一为 Unicode 码点、左闭右开 `[start, end)`、相对 `normalizedBodyText`（A1）。
 * 契约层只做 `Array.from` 码点长度 / 切片基本校验；算法唯一实现在
 * `@handout/deterministic/src/text/code-point.ts`，业务代码不得使用本文件的校验辅助函数。
 */

export const SCHEMA_VERSION = 1 as const;
export const schemaVersionSchema = z.literal(SCHEMA_VERSION);

/** 小写 64 位 hex（SHA-256 / contentHash）。 */
export const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
export const sha256HexSchema = z.string().regex(SHA256_HEX_PATTERN);

/** ISO 8601 时间戳字符串。 */
export const isoTimestampSchema = z.string().datetime();

export const pageIndexKindSchema = z.enum(["pdf_physical", "pptx_slide", "docx_logical_page"]);
export type PageIndexKind = z.infer<typeof pageIndexKindSchema>;

export const documentFormatSchema = z.enum(["pdf", "pptx", "docx"]);
export type DocumentFormat = z.infer<typeof documentFormatSchema>;

/** 格式 ↔ 页码口径固定映射（PDF 物理页 / PPTX 幻灯片序号 / DOCX 确定性逻辑页）。 */
export const PAGE_INDEX_KIND_BY_FORMAT = {
  pdf: "pdf_physical",
  pptx: "pptx_slide",
  docx: "docx_logical_page",
} as const satisfies Record<DocumentFormat, PageIndexKind>;

export const nodeTypeSchema = z.enum(["chapter", "section", "subsection", "paragraph"]);
export type NodeType = z.infer<typeof nodeTypeSchema>;

export const nodeLevelSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
export type NodeLevel = z.infer<typeof nodeLevelSchema>;

/** `nodeType` 与 `level` 固定映射：章 1 / 节 2 / 小节 3 / 段落 4。 */
export const NODE_LEVEL_BY_TYPE = {
  chapter: 1,
  section: 2,
  subsection: 3,
  paragraph: 4,
} as const satisfies Record<NodeType, NodeLevel>;

/** 校验专用码点长度（`Array.from`）；算法请用 `@handout/deterministic` 的 `codePointLength`。 */
export function validationCodePointLength(value: string): number {
  return Array.from(value).length;
}

/** 校验专用码点切片；算法请用 `@handout/deterministic` 的 `sliceByCodePoint`。 */
export function validationSliceByCodePoint(value: string, start: number, end: number): string {
  return Array.from(value).slice(start, end).join("");
}

/** 段落内页级码点区间（`NormalizedParagraph.pageSegments`，绝对坐标，A3）。 */
export const pageSegmentSchema = z
  .object({
    page: z.number().int().min(1),
    charStart: z.number().int().min(0),
    charEnd: z.number().int().min(1),
  })
  .superRefine((segment, ctx) => {
    if (segment.charEnd <= segment.charStart) {
      ctx.addIssue({
        code: "custom",
        path: ["charEnd"],
        message: "charEnd must be greater than charStart",
      });
    }
  });
export type PageSegment = z.infer<typeof pageSegmentSchema>;

/** 提取块内页级码点区间（`ExtractedBlock.pageRuns`，相对块文本，A3）。 */
export const pageRunSchema = z
  .object({
    page: z.number().int().min(1),
    start: z.number().int().min(0),
    end: z.number().int().min(1),
  })
  .superRefine((run, ctx) => {
    if (run.end <= run.start) {
      ctx.addIssue({
        code: "custom",
        path: ["end"],
        message: "end must be greater than start",
      });
    }
  });
export type PageRun = z.infer<typeof pageRunSchema>;
