import { z } from "zod";

import { pageUnavailableReasonSchema } from "../chunk/chunk.ts";
import { sha256HexSchema } from "../structure/primitives.ts";
import { annotationLabelsSchema, disputedFieldsSchema } from "./annotations.ts";
import {
  addDuplicateGoldEvidenceIssues,
  addGoldEvidenceRuleIssues,
  goldEvidenceScalarFields,
  type GoldEvidence,
} from "./gold-evidence.ts";
import { addEvalItemRuleIssues, evalItemBaseFields, itemIdSchema } from "./item.ts";
import { datasetSchemaVersionSchema } from "./manifest.ts";

/**
 * 评测集版本 `contentHash` preimage 契约（FOMA-36 / REQ-M6-001 v3 F-08；计划 v3.1 第 1 项 / A5）。
 *
 * 哈希实现与 `normalizeItemForHash` 唯一实现在 `@handout/deterministic/src/dataset/hash.ts`：
 * - `normalizeItemForHash(item)`：所有可选字段固定显式 `null`（不省略、不用 `undefined`）后再
 *   `canonicalJson`：`page: page ?? null`、`pageUnavailableReason: pageUnavailableReason ?? null`、
 *   `headingPath: headingPath ?? null`、`keyPoint: keyPoint ?? null`；
 * - **`items` 数组按 `item_order` 升序排列**（顺序仅由数组次序表达，**item 对象不写入 `itemOrder`
 *   字段**；`itemOrder` 不进入 preimage）；
 * - `annotationDigest`：各 annotation 行的 `note` 同样规范化为 `note ?? null`，按 `annotatorId` 排序；
 *   `adjudicationDigest`：最终 adjudication 的 `disputeNote` 必填不变；
 * - `contentHash = sha256(canonicalJson({ schemaVersion, items: [按 item_order 升序], annotationDigest,
 *   adjudicationDigest }))`，**排除元数据**（`datasetVersion`、`publishedAt`、导入文件信息、记录随机 id / 时间）；
 * - 双路径一致：同一题项经「手工创建 API（省略可选字段）」「CSV / JSON 导入（显式空值 / 省略）」
 *   写入后 `computeDatasetContentHash` 一致；交换 `itemOrder` 使数组顺序变化 → 哈希变化。
 */

/** 规范化金标证据（哈希 preimage 用；所有可选字段显式 `null`，无 `undefined` / 缺失）。 */
export const datasetHashGoldEvidenceSchema = z
  .object({
    ...goldEvidenceScalarFields,
    page: z.number().int().min(1).nullable(),
    pageUnavailableReason: pageUnavailableReasonSchema.nullable(),
    headingPath: z.array(z.string().min(1)).nullable(),
    keyPoint: z.string().min(1).nullable(),
  })
  .strict()
  .superRefine((evidence, ctx) => {
    addGoldEvidenceRuleIssues(evidence, ctx);
  });
export type DatasetHashGoldEvidence = z.infer<typeof datasetHashGoldEvidenceSchema>;

/** 规范化题项（`normalizeItemForHash(item)` 输出；可选字段显式 `null`，不含 `itemOrder`）。 */
export const datasetHashItemSchema = z
  .object({
    itemId: evalItemBaseFields.itemId,
    handoutVersionId: evalItemBaseFields.handoutVersionId,
    question: evalItemBaseFields.question,
    questionType: evalItemBaseFields.questionType,
    referenceAnswer: evalItemBaseFields.referenceAnswer,
    goldEvidence: z.array(datasetHashGoldEvidenceSchema),
  })
  .strict()
  .superRefine((item, ctx) => {
    addEvalItemRuleIssues(item, ctx);
    addDuplicateGoldEvidenceIssues(item.goldEvidence as GoldEvidence[], ctx, ["goldEvidence"]);
  });
export type DatasetHashItem = z.infer<typeof datasetHashItemSchema>;

/** 规范化标注行（`note` 显式 `null`）。 */
export const datasetHashAnnotationSchema = z
  .object({
    annotatorId: z.string().uuid(),
    labels: annotationLabelsSchema,
    note: z.string().min(1).nullable(),
  })
  .strict();
export type DatasetHashAnnotation = z.infer<typeof datasetHashAnnotationSchema>;

/** 单题项的规范化标注分组（按 `annotatorId` 升序，`annotatorId` 唯一）。 */
export const datasetHashAnnotationGroupSchema = z
  .object({
    itemId: itemIdSchema,
    annotations: z.array(datasetHashAnnotationSchema),
  })
  .strict()
  .superRefine((group, ctx) => {
    const seen = new Set<string>();
    group.annotations.forEach((annotation, index) => {
      if (seen.has(annotation.annotatorId)) {
        ctx.addIssue({
          code: "custom",
          path: ["annotations", index, "annotatorId"],
          message: "同一题项同一 annotatorId 仅一条 annotation 行",
        });
      }
      seen.add(annotation.annotatorId);
      const previous = group.annotations[index - 1];
      if (previous !== undefined && previous.annotatorId >= annotation.annotatorId) {
        ctx.addIssue({
          code: "custom",
          path: ["annotations", index, "annotatorId"],
          message: "annotations 必须按 annotatorId 升序排列",
        });
      }
    });
  });
export type DatasetHashAnnotationGroup = z.infer<typeof datasetHashAnnotationGroupSchema>;

/** 规范化最终裁决（`disputeNote` 必填不变；不含 `adjudicatedAt` / id 等非确定字段）。 */
export const datasetHashAdjudicationSchema = z
  .object({
    adjudicatorId: z.string().uuid(),
    finalLabels: annotationLabelsSchema,
    disputedFields: disputedFieldsSchema,
    disputeNote: z.string().min(1),
  })
  .strict();
export type DatasetHashAdjudication = z.infer<typeof datasetHashAdjudicationSchema>;

/** 单题项最终裁决分组（无裁决时为 `null`）。 */
export const datasetHashAdjudicationGroupSchema = z
  .object({
    itemId: itemIdSchema,
    adjudication: datasetHashAdjudicationSchema.nullable(),
  })
  .strict();
export type DatasetHashAdjudicationGroup = z.infer<typeof datasetHashAdjudicationGroupSchema>;

/**
 * 对外暴露的 `contentHash` preimage：
 * - `items` 按题项 `item_order` 升序排列（顺序由数组表达，不含 `itemOrder` 字段），`itemId` 唯一；
 * - `annotationDigest` / `adjudicationDigest` 为 sha256 hex（分别对按 `itemId` 升序排列的
 *   `DatasetHashAnnotationGroup[]` / `DatasetHashAdjudicationGroup[]` 取 `canonicalJson` 后哈希）。
 */
export const datasetContentHashPreimageSchema = z
  .object({
    schemaVersion: datasetSchemaVersionSchema,
    items: z.array(datasetHashItemSchema),
    annotationDigest: sha256HexSchema,
    adjudicationDigest: sha256HexSchema,
  })
  .strict()
  .superRefine((preimage, ctx) => {
    const seenItemIds = new Set<string>();
    preimage.items.forEach((item, index) => {
      if (seenItemIds.has(item.itemId)) {
        ctx.addIssue({
          code: "custom",
          path: ["items", index, "itemId"],
          message: `items 中 itemId 不得重复: ${item.itemId}`,
        });
      }
      seenItemIds.add(item.itemId);
    });
  });
export type DatasetContentHashPreimage = z.infer<typeof datasetContentHashPreimageSchema>;
