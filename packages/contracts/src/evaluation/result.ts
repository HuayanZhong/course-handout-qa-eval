import { z } from "zod";

import { errorTypeSchema, supportLevelSchema } from "../api/enums.ts";
import {
  addValidationRecordIssues,
  validationCitationCheckSchema,
  validationSchemaCheckSchema,
} from "../api/qa-records.ts";
import { generationCallCountSchema, regeneratedCountSchema } from "../api/qa.ts";
import { citationPairFingerprintSchema } from "../dataset/annotation.ts";
import { itemIdSchema as evaluationItemIdSchema } from "../dataset/item.ts";
import { outcomeSchema } from "../errors/outcome.ts";
import { isoTimestampSchema, sha256HexSchema } from "../structure/primitives.ts";
import { evaluationVersionsSchema } from "./batch.ts";
import { evaluationBatchChunkIdSchema } from "./chunk.ts";
import { faithfulnessSourceSchema, resolvedSupportSourceSchema } from "./enums.ts";
import { addFaithfulnessSupportIssues } from "./model-output.ts";

/**
 * 评测逐题结果与评测批次校验记录契约（REQ-M4-001 F-07～F-17 / AC-10 / AC-14 / AC-17 / AC-19 / AC-28、计划 v3.1 §3.4）。
 *
 * - `evaluation_batch_validation_record` 1—1 关联在线 `validation_record`：仅保存单列
 *   `validationRecordId`（unique，同 workspace 复合 FK；**不设 `onlineValidationRecordId`**），
 *   不复制在线记录内容；定位校验复用 `@handout/deterministic/src/citation/**`；
 * - `citationPairFingerprint = sha256Hex(canonicalJson({ v: "citation-pair-fingerprint-v1", batchId,
 *   itemId, citationPairIndex, citationId, claimText, quotedText }))`（64 位小写 hex，无前缀）；
 * - 支持度来源：有效人工金标（`human_review` / `arbitration`）优先，否则回退模型初判
 *   `model_prejudgment`；模型初判永不标为人工来源；分歧无有效裁决 → `unresolvedArbitration=true`；
 *   仅 1 名有效标注人 → `insufficientAnnotation=true`；0 名标注不计数；
 * - `referenceAnswer` 不进入任何评测记录 / 指标 / trace / 模型输入。
 */

const nonEmptyTextSchema = z.string().trim().min(1);
const countSchema = z.number().int().min(0);

function addUniqueIssues(
  values: readonly string[],
  path: (string | number)[],
  ctx: z.RefinementCtx,
): void {
  if (new Set(values).size !== values.length) {
    ctx.addIssue({ code: "custom", path, message: "values must be unique" });
  }
}

/** 金标片段映射：某锚点映射到的批次片段（`chunkIds` 与 `chunkCharRanges` 一一对应）。 */
export const evaluationGoldAnchorChunkRangeSchema = z
  .object({
    chunkId: evaluationBatchChunkIdSchema,
    charStart: z.number().int().min(0),
    charEnd: z.number().int().min(1),
  })
  .strict()
  .superRefine((range, ctx) => {
    if (range.charEnd <= range.charStart) {
      ctx.addIssue({
        code: "custom",
        path: ["charEnd"],
        message: "charEnd must be greater than charStart",
      });
    }
  });
export type EvaluationGoldAnchorChunkRange = z.infer<typeof evaluationGoldAnchorChunkRangeSchema>;

export const evaluationGoldAnchorMappingSchema = z
  .object({
    anchorIndex: z.number().int().min(0),
    chunkIds: z.array(evaluationBatchChunkIdSchema).min(1),
    chunkCharRanges: z.array(evaluationGoldAnchorChunkRangeSchema).min(1),
  })
  .strict()
  .superRefine((mapping, ctx) => {
    const seen = new Set<string>();
    mapping.chunkIds.forEach((chunkId, index) => {
      if (seen.has(chunkId)) {
        ctx.addIssue({ code: "custom", path: ["chunkIds"], message: "chunkIds must be unique" });
      }
      seen.add(chunkId);
      if (mapping.chunkCharRanges[index]?.chunkId !== chunkId) {
        ctx.addIssue({
          code: "custom",
          path: ["chunkCharRanges", index, "chunkId"],
          message: "chunkCharRanges must correspond 1:1 with chunkIds",
        });
      }
    });
    if (mapping.chunkCharRanges.length !== mapping.chunkIds.length) {
      ctx.addIssue({
        code: "custom",
        path: ["chunkCharRanges"],
        message: "chunkCharRanges must correspond 1:1 with chunkIds",
      });
    }
  });
export type EvaluationGoldAnchorMapping = z.infer<typeof evaluationGoldAnchorMappingSchema>;

/** 金标映射结果（锚点 → GChunk；不依赖模型 / 时间 / 随机 / DB；`not_covered_by_handout` 题锚点为空）。 */
export const evaluationGoldMappingSchema = z
  .object({
    anchors: z.array(evaluationGoldAnchorMappingSchema),
    anchorCount: countSchema,
  })
  .strict()
  .superRefine((mapping, ctx) => {
    if (mapping.anchors.length !== mapping.anchorCount) {
      ctx.addIssue({
        code: "custom",
        path: ["anchorCount"],
        message: "anchorCount must equal anchors.length",
      });
    }
    mapping.anchors.forEach((anchor, index) => {
      if (anchor.anchorIndex !== index) {
        ctx.addIssue({
          code: "custom",
          path: ["anchors", index, "anchorIndex"],
          message: "anchors must be sorted by anchorIndex 0..N-1",
        });
      }
    });
  });
export type EvaluationGoldMapping = z.infer<typeof evaluationGoldMappingSchema>;

/** 支持度模型初判调用版本信息（模型 / 提示词版本 + 内容哈希进记录）。 */
export const evaluationModelPromptCallSchema = z
  .object({
    modelVersion: nonEmptyTextSchema,
    promptVersion: nonEmptyTextSchema,
    promptContentHash: sha256HexSchema,
  })
  .strict();
export type EvaluationModelPromptCall = z.infer<typeof evaluationModelPromptCallSchema>;

/** 有效人工标注摘要项（按 `annotatorId` 去重取最新；指纹不匹配记录不计入）。 */
export const evaluationValidAnnotationSchema = z
  .object({
    id: z.string().uuid(),
    annotatorId: z.string().uuid(),
    supportLevel: supportLevelSchema,
    submittedAt: isoTimestampSchema,
  })
  .strict();
export type EvaluationValidAnnotation = z.infer<typeof evaluationValidAnnotationSchema>;

export const evaluationAnnotationSummarySchema = z
  .object({
    annotatorCount: countSchema,
    validAnnotations: z.array(evaluationValidAnnotationSchema),
    fingerprintMismatchCount: countSchema,
    adjudicated: z.boolean(),
    adjudicationLevel: supportLevelSchema.nullable(),
  })
  .strict()
  .superRefine((summary, ctx) => {
    const annotatorIds = summary.validAnnotations.map((annotation) => annotation.annotatorId);
    addUniqueIssues(annotatorIds, ["validAnnotations"], ctx);
    if (summary.annotatorCount !== summary.validAnnotations.length) {
      ctx.addIssue({
        code: "custom",
        path: ["annotatorCount"],
        message: "annotatorCount must equal validAnnotations.length",
      });
    }
    if (summary.adjudicated && summary.adjudicationLevel === null) {
      ctx.addIssue({
        code: "custom",
        path: ["adjudicationLevel"],
        message: "adjudicationLevel is required when adjudicated=true",
      });
    }
    if (!summary.adjudicated && summary.adjudicationLevel !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["adjudicationLevel"],
        message: "adjudicationLevel must be null when adjudicated=false",
      });
    }
  });
export type EvaluationAnnotationSummary = z.infer<typeof evaluationAnnotationSummarySchema>;

/**
 * 逐结论—引用对评估结果（支持度初判 / 人工合并 / 最终口径 / 来源 / 置信度摘要）。
 */
export const evaluationCitationPairResultSchema = z
  .object({
    citationPairIndex: z.number().int().min(0),
    citationPairFingerprint: citationPairFingerprintSchema,
    claimId: nonEmptyTextSchema,
    citationId: nonEmptyTextSchema,
    goldHit: z.boolean(),
    coveredAnchorIndices: z.array(z.number().int().min(0)),
    pageMatches: z.boolean(),
    modelSupportLevel: supportLevelSchema,
    modelSupportReason: nonEmptyTextSchema,
    modelCall: evaluationModelPromptCallSchema,
    annotationSummary: evaluationAnnotationSummarySchema,
    resolvedSupportLevel: supportLevelSchema,
    resolvedSource: resolvedSupportSourceSchema,
    unresolvedArbitration: z.boolean(),
    insufficientAnnotation: z.boolean(),
  })
  .strict()
  .superRefine((pair, ctx) => {
    const addIssue = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: "custom", path, message });
    };
    if (new Set(pair.coveredAnchorIndices).size !== pair.coveredAnchorIndices.length) {
      addIssue(["coveredAnchorIndices"], "coveredAnchorIndices must be unique");
    }
    if (pair.goldHit !== pair.coveredAnchorIndices.length > 0) {
      addIssue(["goldHit"], "goldHit must equal coveredAnchorIndices.length > 0");
    }

    const { annotationSummary: summary } = pair;
    const annotatorCount = summary.annotatorCount;
    const allAnnotatorsAgree =
      annotatorCount >= 2 &&
      new Set(summary.validAnnotations.map((annotation) => annotation.supportLevel)).size === 1;

    if (pair.insufficientAnnotation !== (annotatorCount === 1)) {
      addIssue(
        ["insufficientAnnotation"],
        "insufficientAnnotation must be true iff annotatorCount === 1",
      );
    }
    if (annotatorCount >= 2 && allAnnotatorsAgree) {
      if (pair.unresolvedArbitration) {
        addIssue(
          ["unresolvedArbitration"],
          "unresolvedArbitration must be false when annotators agree",
        );
      }
      if (summary.adjudicated) {
        addIssue(
          ["annotationSummary", "adjudicated"],
          "adjudication is not expected when annotators agree",
        );
      }
      const agreedLevel = summary.validAnnotations[0]?.supportLevel;
      if (pair.resolvedSource !== "human_review") {
        addIssue(["resolvedSource"], "resolvedSource must be human_review when annotators agree");
      }
      if (pair.resolvedSupportLevel !== agreedLevel) {
        addIssue(
          ["resolvedSupportLevel"],
          "resolvedSupportLevel must equal agreed annotation level",
        );
      }
    } else if (annotatorCount >= 2 && !allAnnotatorsAgree) {
      if (summary.adjudicated) {
        if (pair.unresolvedArbitration) {
          addIssue(
            ["unresolvedArbitration"],
            "unresolvedArbitration must be false when adjudication exists",
          );
        }
        if (pair.resolvedSource !== "arbitration") {
          addIssue(["resolvedSource"], "resolvedSource must be arbitration when adjudicated");
        }
        if (pair.resolvedSupportLevel !== summary.adjudicationLevel) {
          addIssue(
            ["resolvedSupportLevel"],
            "resolvedSupportLevel must equal adjudicationLevel for arbitration",
          );
        }
      } else {
        if (!pair.unresolvedArbitration) {
          addIssue(
            ["unresolvedArbitration"],
            "unresolvedArbitration must be true when annotators disagree without adjudication",
          );
        }
        if (pair.resolvedSource !== "model_prejudgment") {
          addIssue(
            ["resolvedSource"],
            "resolvedSource must fall back to model_prejudgment without adjudication",
          );
        }
        if (pair.resolvedSupportLevel !== pair.modelSupportLevel) {
          addIssue(
            ["resolvedSupportLevel"],
            "resolvedSupportLevel must equal modelSupportLevel when falling back",
          );
        }
      }
    } else {
      if (summary.adjudicated || summary.adjudicationLevel !== null) {
        addIssue(
          ["annotationSummary", "adjudicated"],
          "adjudication requires at least 2 annotators",
        );
      }
      if (pair.unresolvedArbitration) {
        addIssue(
          ["unresolvedArbitration"],
          "unresolvedArbitration must be false when fewer than 2 annotators",
        );
      }
      if (pair.resolvedSource !== "model_prejudgment") {
        addIssue(
          ["resolvedSource"],
          "resolvedSource must be model_prejudgment when fewer than 2 annotators",
        );
      }
      if (pair.resolvedSupportLevel !== pair.modelSupportLevel) {
        addIssue(
          ["resolvedSupportLevel"],
          "resolvedSupportLevel must equal modelSupportLevel when falling back",
        );
      }
    }
  });
export type EvaluationCitationPairResult = z.infer<typeof evaluationCitationPairResultSchema>;

/** 断言级忠实度结果（`assertionText` 为去空白规范化去重后的断言文本；仅 ID 级支撑引用）。 */
export const evaluationFaithfulnessAssertionResultSchema = z
  .object({
    assertionIndex: z.number().int().min(0),
    assertionText: nonEmptyTextSchema,
    citationIds: z.array(nonEmptyTextSchema).min(1),
    grounded: z.boolean(),
    supportingCitationIds: z.array(nonEmptyTextSchema),
    source: faithfulnessSourceSchema,
    modelVersion: nonEmptyTextSchema,
    promptVersion: nonEmptyTextSchema,
    promptContentHash: sha256HexSchema,
  })
  .strict()
  .superRefine((assertion, ctx) => {
    addUniqueIssues(assertion.citationIds, ["citationIds"], ctx);
    addFaithfulnessSupportIssues(assertion, ctx, {
      allowedCitationIds: new Set(assertion.citationIds),
    });
  });
export type EvaluationFaithfulnessAssertionResult = z.infer<
  typeof evaluationFaithfulnessAssertionResultSchema
>;

/** 逐题模型调用计数（生成 / 查询改写 / 支持度初判 / 忠实度）。 */
export const evaluationModelCallCountsSchema = z
  .object({
    generation: countSchema,
    queryRewrite: countSchema,
    supportJudge: countSchema,
    faithfulness: countSchema,
  })
  .strict();
export type EvaluationModelCallCounts = z.infer<typeof evaluationModelCallCountsSchema>;

/** 逐题指标分量（确定性投影，供指标 / 归因 / 复算复用；`referenceAnswer` 永不出现）。 */
export const evaluationMetricComponentsSchema = z
  .object({
    pairCount: countSchema,
    goldHitPairCount: countSchema,
    anchorCount: countSchema,
    coveredAnchorCount: countSchema,
    topKHit: z.boolean(),
    firstGoldChunkRank: z.number().int().min(1).nullable(),
    assertionCount: countSchema,
    groundedAssertionCount: countSchema,
    notCoveredQuestion: z.boolean(),
  })
  .strict()
  .superRefine((components, ctx) => {
    const addIssue = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: "custom", path, message });
    };
    if (components.goldHitPairCount > components.pairCount) {
      addIssue(["goldHitPairCount"], "goldHitPairCount must be <= pairCount");
    }
    if (components.coveredAnchorCount > components.anchorCount) {
      addIssue(["coveredAnchorCount"], "coveredAnchorCount must be <= anchorCount");
    }
    if (components.groundedAssertionCount > components.assertionCount) {
      addIssue(["groundedAssertionCount"], "groundedAssertionCount must be <= assertionCount");
    }
    if (components.topKHit !== (components.firstGoldChunkRank !== null)) {
      addIssue(["topKHit"], "topKHit must be true iff firstGoldChunkRank is non-null");
    }
    if (components.anchorCount === 0 && components.topKHit) {
      addIssue(["topKHit"], "topKHit must be false when anchorCount is 0");
    }
  });
export type EvaluationMetricComponents = z.infer<typeof evaluationMetricComponentsSchema>;

/** 逐题引用对摘要（与 `citationPairResults` / `metricComponents` 一致）。 */
export const evaluationPairSummarySchema = z
  .object({
    citationPairCount: countSchema,
    goldHitPairCount: countSchema,
    coveredAnchorCount: countSchema,
    resolvedSupportCounts: z
      .object({
        fully_supported: countSchema,
        partially_supported: countSchema,
        not_supported: countSchema,
      })
      .strict(),
    sourceCounts: z
      .object({
        model_prejudgment: countSchema,
        human_review: countSchema,
        arbitration: countSchema,
      })
      .strict(),
    fingerprintMismatchCount: countSchema,
    unresolvedArbitrationCount: countSchema,
    insufficientAnnotationCount: countSchema,
  })
  .strict()
  .superRefine((summary, ctx) => {
    const addIssue = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: "custom", path, message });
    };
    if (summary.goldHitPairCount > summary.citationPairCount) {
      addIssue(["goldHitPairCount"], "goldHitPairCount must be <= citationPairCount");
    }
    const supportSum =
      summary.resolvedSupportCounts.fully_supported +
      summary.resolvedSupportCounts.partially_supported +
      summary.resolvedSupportCounts.not_supported;
    if (supportSum !== summary.citationPairCount) {
      addIssue(["resolvedSupportCounts"], "resolvedSupportCounts must sum to citationPairCount");
    }
    const sourceSum =
      summary.sourceCounts.model_prejudgment +
      summary.sourceCounts.human_review +
      summary.sourceCounts.arbitration;
    if (sourceSum !== summary.citationPairCount) {
      addIssue(["sourceCounts"], "sourceCounts must sum to citationPairCount");
    }
  });
export type EvaluationPairSummary = z.infer<typeof evaluationPairSummarySchema>;

export const evaluationAssertionSummarySchema = z
  .object({
    assertionCount: countSchema,
    groundedCount: countSchema,
  })
  .strict()
  .superRefine((summary, ctx) => {
    if (summary.groundedCount > summary.assertionCount) {
      ctx.addIssue({
        code: "custom",
        path: ["groundedCount"],
        message: "groundedCount must be <= assertionCount",
      });
    }
  });
export type EvaluationAssertionSummary = z.infer<typeof evaluationAssertionSummarySchema>;

/** outcome 与引用对 / 断言计数关系（结果行与评测校验记录共用）：answered 至少 1 对 / 1 断言，其余为 0。 */
export function addOutcomePairAssertionIssues(
  outcome: z.infer<typeof outcomeSchema>,
  count: { pairCount: number; assertionCount: number },
  ctx: z.RefinementCtx,
  paths: { pairPath: (string | number)[]; assertionPath: (string | number)[] },
): void {
  const answered = outcome === "answered";
  if (answered && count.pairCount === 0) {
    ctx.addIssue({
      code: "custom",
      path: paths.pairPath,
      message: "outcome=answered requires at least one citation pair",
    });
  } else if (!answered && count.pairCount !== 0) {
    ctx.addIssue({
      code: "custom",
      path: paths.pairPath,
      message: `outcome=${outcome} must have zero citation pairs`,
    });
  }
  if (answered && count.assertionCount === 0) {
    ctx.addIssue({
      code: "custom",
      path: paths.assertionPath,
      message: "outcome=answered requires at least one assertion",
    });
  } else if (!answered && count.assertionCount !== 0) {
    ctx.addIssue({
      code: "custom",
      path: paths.assertionPath,
      message: `outcome=${outcome} must have zero assertions`,
    });
  }
}

/**
 * `evaluation_item_result` 行契约（每个 `succeeded` 题项恰 1 份；与 `qa_record` / 校验记录 1—1）。
 * 说明：本 schema 为结果视图（不含 `workspaceId`）；`evaluationBatchValidationRecordSchema` 含 `workspaceId`，
 * PR-D 行映射按各自 schema 边界处理，不混用二者。
 */
export const evaluationItemResultSchema = z
  .object({
    evaluationResultId: z.string().uuid(),
    batchId: z.string().uuid(),
    evalItemId: z.string().uuid(),
    itemId: evaluationItemIdSchema,
    itemOrder: z.number().int().min(1),
    outcome: outcomeSchema,
    qaRecordId: z.string().uuid(),
    validationRecordId: z.string().uuid(),
    goldMapping: evaluationGoldMappingSchema,
    pairSummary: evaluationPairSummarySchema,
    assertionSummary: evaluationAssertionSummarySchema,
    errorTypes: z.array(errorTypeSchema),
    metricComponents: evaluationMetricComponentsSchema,
    refusalCorrect: z.boolean(),
    versions: evaluationVersionsSchema,
    createdAt: isoTimestampSchema,
  })
  .strict()
  .superRefine((result, ctx) => {
    const addIssue = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: "custom", path, message });
    };
    addUniqueIssues(result.errorTypes, ["errorTypes"], ctx);

    const { metricComponents: components, pairSummary, assertionSummary } = result;
    if (components.pairCount !== pairSummary.citationPairCount) {
      addIssue(
        ["metricComponents", "pairCount"],
        "pairCount must equal pairSummary.citationPairCount",
      );
    }
    if (components.goldHitPairCount !== pairSummary.goldHitPairCount) {
      addIssue(
        ["metricComponents", "goldHitPairCount"],
        "goldHitPairCount must equal pairSummary.goldHitPairCount",
      );
    }
    if (components.coveredAnchorCount !== pairSummary.coveredAnchorCount) {
      addIssue(
        ["metricComponents", "coveredAnchorCount"],
        "coveredAnchorCount must equal pairSummary.coveredAnchorCount",
      );
    }
    if (components.anchorCount !== result.goldMapping.anchorCount) {
      addIssue(
        ["metricComponents", "anchorCount"],
        "anchorCount must equal goldMapping.anchorCount",
      );
    }
    if (pairSummary.coveredAnchorCount > result.goldMapping.anchorCount) {
      addIssue(
        ["pairSummary", "coveredAnchorCount"],
        "coveredAnchorCount must be <= goldMapping.anchorCount",
      );
    }
    if (components.assertionCount !== assertionSummary.assertionCount) {
      addIssue(
        ["metricComponents", "assertionCount"],
        "assertionCount must equal assertionSummary.assertionCount",
      );
    }
    if (components.groundedAssertionCount !== assertionSummary.groundedCount) {
      addIssue(
        ["metricComponents", "groundedAssertionCount"],
        "groundedAssertionCount must equal assertionSummary.groundedCount",
      );
    }

    addOutcomePairAssertionIssues(
      result.outcome,
      {
        pairCount: pairSummary.citationPairCount,
        assertionCount: assertionSummary.assertionCount,
      },
      ctx,
      {
        pairPath: ["pairSummary", "citationPairCount"],
        assertionPath: ["assertionSummary", "assertionCount"],
      },
    );

    // 未覆盖题（not_covered_by_handout）无金标锚点；无金标命中对时不得有被覆盖锚点
    if (components.notCoveredQuestion && result.goldMapping.anchorCount !== 0) {
      addIssue(
        ["goldMapping", "anchorCount"],
        "not_covered_by_handout item must have zero gold anchors",
      );
    }
    if (pairSummary.goldHitPairCount === 0 && pairSummary.coveredAnchorCount !== 0) {
      addIssue(
        ["pairSummary", "coveredAnchorCount"],
        "coveredAnchorCount must be 0 when goldHitPairCount is 0",
      );
    }

    // 正确拒答仅在「未覆盖题且非 answered」时为 true
    const expectedRefusalCorrect = components.notCoveredQuestion && result.outcome !== "answered";
    if (result.refusalCorrect !== expectedRefusalCorrect) {
      addIssue(
        ["refusalCorrect"],
        "refusalCorrect must equal (notCoveredQuestion && outcome !== answered)",
      );
    }
  });
export type EvaluationItemResult = z.infer<typeof evaluationItemResultSchema>;

/**
 * `evaluation_batch_validation_record` 行契约（每 `succeeded` 题项 1 份，与 `qa_record` 1—1 同事务；
 * `id` 为评测校验记录自身 id；单列 `validationRecordId` 关联在线 `validation_record`，不复制内容）。
 */
export const evaluationBatchValidationRecordSchema = z
  .object({
    id: z.string().uuid(),
    workspaceId: z.string().uuid(),
    batchId: z.string().uuid(),
    itemId: evaluationItemIdSchema,
    evalItemId: z.string().uuid(),
    qaRecordId: z.string().uuid(),
    validationRecordId: z.string().uuid(),
    outcome: outcomeSchema,
    regeneratedCount: regeneratedCountSchema,
    generationCallCount: generationCallCountSchema,
    schemaChecks: z.array(validationSchemaCheckSchema),
    citationChecks: z.array(validationCitationCheckSchema),
    citationPairResults: z.array(evaluationCitationPairResultSchema),
    faithfulnessResults: z.array(evaluationFaithfulnessAssertionResultSchema),
    errorTypes: z.array(errorTypeSchema),
    refusalCorrect: z.boolean(),
    modelCallCounts: evaluationModelCallCountsSchema,
    itemAttemptCount: z.number().int().min(1),
    versions: evaluationVersionsSchema,
    createdAt: isoTimestampSchema,
  })
  .strict()
  .superRefine((record, ctx) => {
    const addIssue = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: "custom", path, message });
    };

    // 复用在线校验记录尝试 / 结果一致性规则（schemaChecks / citationChecks）
    addValidationRecordIssues(record, ctx);

    const answered = record.outcome === "answered";
    addOutcomePairAssertionIssues(
      record.outcome,
      {
        pairCount: record.citationPairResults.length,
        assertionCount: record.faithfulnessResults.length,
      },
      ctx,
      {
        pairPath: ["citationPairResults"],
        assertionPath: ["faithfulnessResults"],
      },
    );

    record.citationPairResults.forEach((pair, index) => {
      if (pair.citationPairIndex !== index) {
        addIssue(
          ["citationPairResults", index, "citationPairIndex"],
          "citationPairResults must be ordered 0..N-1 exactly once",
        );
      }
    });
    addUniqueIssues(
      record.citationPairResults.map((pair) => pair.citationPairFingerprint),
      ["citationPairResults"],
      ctx,
    );

    // 最终尝试保留的引用与 citationPairResults 1:1（顺序 = qa_record.citations 顺序）：
    // 模块 3 mergeKeptItemsByCitationId 会把同一 citationId 的多条保留结论合并为 1 条最终 citation
    // （claimText 以 \n 拼接、claimId 仅生成 1 个），而 kept citationChecks 仍按 validation.items 逐条保留；
    // 因此对最终尝试 kept=true 的 checks 按首次出现顺序对 citationId 去重后，其序列必须与
    // citationPairResults[].citationId 逐位一致且等长。多结论同片段 → 合并为 1 个引用对
    // （claimText 为合并值，支持度 / 指纹 citationPairFingerprint / 忠实度断言均以合并后的 claimText 计算）。
    const finalKeptChecks = record.citationChecks.filter(
      (check) => check.attempt === record.generationCallCount && check.kept,
    );
    const dedupedFinalKeptCitationIds: string[] = [];
    finalKeptChecks.forEach((check, index) => {
      if (check.citationId === null) {
        addIssue(
          ["citationChecks", index],
          "kept citationChecks of the final attempt must have non-null citationId",
        );
        return;
      }
      if (!dedupedFinalKeptCitationIds.includes(check.citationId)) {
        dedupedFinalKeptCitationIds.push(check.citationId);
      }
    });
    if (record.citationPairResults.length !== dedupedFinalKeptCitationIds.length) {
      addIssue(
        ["citationPairResults"],
        "citationPairResults must match the deduplicated kept citationChecks of the final attempt (by citationId, first occurrence order)",
      );
    } else {
      dedupedFinalKeptCitationIds.forEach((citationId, index) => {
        if (record.citationPairResults[index]?.citationId !== citationId) {
          addIssue(
            ["citationPairResults", index, "citationId"],
            "citationPairResults must match the deduplicated kept citationChecks of the final attempt (by citationId, first occurrence order)",
          );
        }
      });
    }

    record.faithfulnessResults.forEach((assertion, index) => {
      if (assertion.assertionIndex !== index) {
        addIssue(
          ["faithfulnessResults", index, "assertionIndex"],
          "faithfulnessResults must be ordered 0..M-1 exactly once",
        );
      }
    });

    // 逐对支持度 / 逐断言忠实度的模型与提示词版本 + 哈希必须等于批次 versions 记录
    record.citationPairResults.forEach((pair, index) => {
      if (pair.modelCall.modelVersion !== record.versions.models.supportJudgeModelVersion) {
        addIssue(
          ["citationPairResults", index, "modelCall", "modelVersion"],
          "modelCall.modelVersion must equal versions.models.supportJudgeModelVersion",
        );
      }
      if (pair.modelCall.promptVersion !== record.versions.promptBindings.supportJudge.version) {
        addIssue(
          ["citationPairResults", index, "modelCall", "promptVersion"],
          "modelCall.promptVersion must equal versions.promptBindings.supportJudge.version",
        );
      }
      if (
        pair.modelCall.promptContentHash !== record.versions.promptBindings.supportJudge.contentHash
      ) {
        addIssue(
          ["citationPairResults", index, "modelCall", "promptContentHash"],
          "modelCall.promptContentHash must equal versions.promptBindings.supportJudge.contentHash",
        );
      }
    });
    record.faithfulnessResults.forEach((assertion, index) => {
      if (assertion.modelVersion !== record.versions.models.faithfulnessModelVersion) {
        addIssue(
          ["faithfulnessResults", index, "modelVersion"],
          "modelVersion must equal versions.models.faithfulnessModelVersion",
        );
      }
      if (assertion.promptVersion !== record.versions.promptBindings.faithfulness.version) {
        addIssue(
          ["faithfulnessResults", index, "promptVersion"],
          "promptVersion must equal versions.promptBindings.faithfulness.version",
        );
      }
      if (assertion.promptContentHash !== record.versions.promptBindings.faithfulness.contentHash) {
        addIssue(
          ["faithfulnessResults", index, "promptContentHash"],
          "promptContentHash must equal versions.promptBindings.faithfulness.contentHash",
        );
      }
    });

    addUniqueIssues(record.errorTypes, ["errorTypes"], ctx);

    if (record.modelCallCounts.generation !== record.generationCallCount) {
      addIssue(
        ["modelCallCounts", "generation"],
        "modelCallCounts.generation must equal generationCallCount",
      );
    }
    const expectedJudgeCalls = answered ? 1 : 0;
    if (record.modelCallCounts.supportJudge !== expectedJudgeCalls) {
      addIssue(
        ["modelCallCounts", "supportJudge"],
        "supportJudge calls must be 1 for answered items and 0 otherwise",
      );
    }
    if (record.modelCallCounts.faithfulness !== expectedJudgeCalls) {
      addIssue(
        ["modelCallCounts", "faithfulness"],
        "faithfulness calls must be 1 for answered items and 0 otherwise",
      );
    }
  });
export type EvaluationBatchValidationRecord = z.infer<typeof evaluationBatchValidationRecordSchema>;
