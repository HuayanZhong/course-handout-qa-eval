import { z } from "zod";

import { evalItemInputSchema } from "./item.ts";

/**
 * 评测集导入模板常量（FOMA-36 / REQ-M6-001 F-04、F-06、F-07；计划 v2.1 §3.4 定稿）。
 *
 * - CSV：UTF-8（可带 BOM，BOM 由解析器剥离）；RFC 4180 引号转义；首行表头必须与模板完全一致
 *   （顺序固定，未知 / 缺少列拒绝）；完全空行忽略；`row` 为记录在文件中的 1 起始物理起始行号
 *   （表头 = 1，首条数据 = 2；多行引号字段按起始行计）。
 * - 评测集 CSV 列：`itemId,handoutVersionId,question,questionType,referenceAnswer,goldEvidence`；
 *   `goldEvidence` 单元格为 JSON 数组字符串（`not_covered_by_handout` 允许 `[]`，空单元格视为缺失）。
 * - 标注 CSV 列：`itemId,referenceAnswer,goldEvidence,questionType,note`（不含 `annotatorId` 列）。
 * - 裁决 CSV 列：`itemId,finalReferenceAnswer,finalGoldEvidence,finalQuestionType,disputedFields,disputeNote`
 *   （`finalGoldEvidence` / `disputedFields` 为 JSON 数组字符串；不含 `adjudicatorId` 列）。
 * - JSON 模板：评测集为题项对象数组（`evalItemSchema[]`）；标注 / 裁决见 `annotations.ts`。
 */

export const DATASET_IMPORT_FORMATS = ["csv", "json"] as const;
export const datasetImportFormatSchema = z.enum(DATASET_IMPORT_FORMATS);
export type DatasetImportFormat = z.infer<typeof datasetImportFormatSchema>;

export const DATASET_CSV_COLUMNS = [
  "itemId",
  "handoutVersionId",
  "question",
  "questionType",
  "referenceAnswer",
  "goldEvidence",
] as const;
export type DatasetCsvColumn = (typeof DATASET_CSV_COLUMNS)[number];

export const ANNOTATION_CSV_COLUMNS = [
  "itemId",
  "referenceAnswer",
  "goldEvidence",
  "questionType",
  "note",
] as const;
export type AnnotationCsvColumn = (typeof ANNOTATION_CSV_COLUMNS)[number];

export const ADJUDICATION_CSV_COLUMNS = [
  "itemId",
  "finalReferenceAnswer",
  "finalGoldEvidence",
  "finalQuestionType",
  "disputedFields",
  "disputeNote",
] as const;
export type AdjudicationCsvColumn = (typeof ADJUDICATION_CSV_COLUMNS)[number];

/** CSV 表头行（与列定义同源，顺序固定）。 */
export const DATASET_CSV_HEADER = DATASET_CSV_COLUMNS.join(",");
export const ANNOTATION_CSV_HEADER = ANNOTATION_CSV_COLUMNS.join(",");
export const ADJUDICATION_CSV_HEADER = ADJUDICATION_CSV_COLUMNS.join(",");

/** 评测集 JSON 模板：题项对象数组（`itemOrder` 可选；省略按数组序生成 1..N）。 */
export const datasetImportJsonSchema = z.array(evalItemInputSchema).min(1);

export const SOURCE_FILE_NAME_MAX_LENGTH = 128;

/**
 * `sourceFileName`：仅接受净化后的 basename —— 不含路径分隔符（`/`、`\`）、不含 `..`、
 * 不含 NUL / 换行等控制字符、非 `.`、长度 ≤ 128；不存绝对路径、不进日志。
 */
function hasForbiddenFileNameChar(name: string): boolean {
  for (let index = 0; index < name.length; index += 1) {
    const code = name.charCodeAt(index);
    if (code === 0x2f || code === 0x5c || code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export const sourceFileNameSchema = z
  .string()
  .min(1)
  .max(SOURCE_FILE_NAME_MAX_LENGTH)
  .refine(
    (name) =>
      name !== "." &&
      !name.includes("..") &&
      !hasForbiddenFileNameChar(name) &&
      name.trim() === name,
    {
      message:
        "sourceFileName 必须为净化后的 basename（无路径分隔符、无 ..、无控制字符，≤128 字符）",
    },
  );
export type SourceFileName = z.infer<typeof sourceFileNameSchema>;

/** CSV / JSON 文本导入请求（评测集、标注、裁决与支持度标注导入共用；不调用模型）。 */
export const textImportRequestSchema = z
  .object({
    format: datasetImportFormatSchema,
    content: z.string().min(1),
    sourceFileName: sourceFileNameSchema.optional(),
  })
  .strict();
export type TextImportRequest = z.infer<typeof textImportRequestSchema>;
