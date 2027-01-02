import { z } from "zod";

import { pageUnavailableReasonSchema } from "../chunk/chunk.ts";
import { sha256HexSchema } from "../structure/primitives.ts";

/**
 * 金标证据契约（FOMA-36 / REQ-M6-001 F-03、F-05；计划 v2.1 §3.4）。
 *
 * 金标证据锚定**讲义原文位置**：
 * - `handoutVersionId`（须等于所属题项的 `handoutVersionId`）+ `contentHash`（讲义版本文档内容哈希，
 *   即 `normalizedBodyDigest = sha256(utf8(normalizedBodyText))`）；
 * - `page`（1 起始页码，可空但为 `null` 时必须带 `pageUnavailableReason = "PAGE_INFO_UNAVAILABLE"`）；
 * - `charStart` / `charEnd`（相对 `normalizedBodyText` 的 Unicode 码点偏移，左闭右开，`charEnd > charStart`）；
 * - `quote`（短引文，用于定位校验）；可选 `headingPath` / `keyPoint`；
 * - **禁止** `chunkId` / 稳定片段编号：本 schema `.strict()`，任何未声明字段（含 `chunkId`）直接拒绝。
 */

export const GOLD_EVIDENCE_PAGE_UNAVAILABLE_REASON = "PAGE_INFO_UNAVAILABLE" as const;

/** 金标证据标量字段（普通 schema 与规范化哈希 schema 共用，避免两处漂移）。 */
export const goldEvidenceScalarFields = {
  handoutVersionId: z.string().uuid(),
  contentHash: sha256HexSchema,
  charStart: z.number().int().min(0),
  charEnd: z.number().int().min(1),
  quote: z.string().min(1),
} as const;

interface GoldEvidenceRuleInput {
  page: number | null;
  pageUnavailableReason?: string | null | undefined;
  charStart: number;
  charEnd: number;
}

export function addGoldEvidenceRuleIssues(
  evidence: GoldEvidenceRuleInput,
  ctx: z.RefinementCtx,
  basePath: readonly (string | number)[] = [],
): void {
  if (evidence.charEnd <= evidence.charStart) {
    ctx.addIssue({
      code: "custom",
      path: [...basePath, "charEnd"],
      message: "charEnd must be > charStart",
    });
  }
  if (evidence.page === null) {
    if (evidence.pageUnavailableReason !== GOLD_EVIDENCE_PAGE_UNAVAILABLE_REASON) {
      ctx.addIssue({
        code: "custom",
        path: [...basePath, "pageUnavailableReason"],
        message: `page=null 时 pageUnavailableReason 必须为 ${GOLD_EVIDENCE_PAGE_UNAVAILABLE_REASON}`,
      });
    }
  } else if (evidence.pageUnavailableReason === GOLD_EVIDENCE_PAGE_UNAVAILABLE_REASON) {
    ctx.addIssue({
      code: "custom",
      path: [...basePath, "pageUnavailableReason"],
      message: "page 非空时 pageUnavailableReason 必须省略或为 null",
    });
  }
}

export const goldEvidenceSchema = z
  .object({
    ...goldEvidenceScalarFields,
    page: z.number().int().min(1).nullable(),
    pageUnavailableReason: pageUnavailableReasonSchema.nullable().optional(),
    headingPath: z.array(z.string().min(1)).min(1).nullable().optional(),
    keyPoint: z.string().trim().min(1).nullable().optional(),
  })
  .strict()
  .superRefine((evidence, ctx) => {
    addGoldEvidenceRuleIssues(evidence, ctx);
  });
export type GoldEvidence = z.infer<typeof goldEvidenceSchema>;

/**
 * 同一题项 / 标注标签内金标证据不得重复：
 * 以 `handoutVersionId + contentHash + page + charStart + charEnd + quote` 为唯一键。
 */
export function addDuplicateGoldEvidenceIssues(
  evidence: readonly GoldEvidence[],
  ctx: z.RefinementCtx,
  basePath: readonly (string | number)[] = [],
): void {
  if (evidence.length < 2) {
    return;
  }
  const seen = new Set<string>();
  evidence.forEach((item, index) => {
    const key = [
      item.handoutVersionId,
      item.contentHash,
      item.page ?? "null",
      String(item.charStart),
      String(item.charEnd),
      item.quote,
    ].join("\u0000");
    if (seen.has(key)) {
      ctx.addIssue({
        code: "custom",
        path: [...basePath, index],
        message: "同一题项金标证据不得重复",
      });
    }
    seen.add(key);
  });
}
