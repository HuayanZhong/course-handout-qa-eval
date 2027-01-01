/**
 * 在线引用确定性校验（结构化输出 Schema + 三项定位校验）—— 纯确定性实现，不调用模型。
 *
 * 架构师 C5-2：`validateModelOutput` 不接收 schema 参数，直接 import `@handout/contracts`
 * 的 `qaModelOutputSchema`（唯一实现；`@handout/deterministic` 不直接依赖 zod）。
 *
 * 校验项（REQ F-18）：
 * 1. 结构化输出 Schema 校验（全部对象层 strict + 跨字段规则）→ 失败原因 `schema_invalid`；
 * 2. 引用编号 ∈ 本次 top K 候选片段集合 → `citation_id_not_in_retrieval`；
 * 3. 引用原文在所引片段中按规范化规则逐字连续定位 → `quoted_text_not_found`；
 * 4. 引用页码 = 引用原文起始偏移所在页（跨页以起始页为准）→ `cited_page_mismatch`。
 * 在线不做支持度 / 忠实度判定。
 */

import { qaModelOutputSchema, type CitationFailureReason } from "@handout/contracts";

import { locateQuotedText } from "./locate.ts";
import { resolveCitedPage, type PageSpan } from "./page-map.ts";

export interface ValidationChunk {
  chunkId: string;
  text: string;
  /** 逐页字符区间（相对片段文本，半开区间）；缺失时页码无法验证。 */
  pageSpans: readonly PageSpan[];
}

export interface ValidateModelOutputInput {
  rawOutput: unknown;
  allowedChunkIds: readonly string[];
  chunks: readonly ValidationChunk[];
}

export interface SchemaCheckIssue {
  path: string;
  message: string;
}

export interface CitationCheckDetails {
  citationIdInRetrieval: boolean;
  quotedTextLocated: boolean;
  pageMatches: boolean;
}

export interface CitationValidationItem {
  index: number;
  citationId: string;
  claimText: string;
  quotedText: string;
  citedPage: number;
  rationale: string;
  checks: CitationCheckDetails;
  failureReasonCodes: CitationFailureReason[];
  /** 引用原文起始偏移所在页（无法定位 / 无 page_spans 时为 null）。 */
  expectedPage: number | null;
  /** 引用原文在片段原文中的起始偏移（UTF-16，含）。 */
  charStart: number | null;
  /** 引用原文在片段原文中的结束偏移（UTF-16，不含）。 */
  charEnd: number | null;
  passed: boolean;
}

export interface ValidationResult {
  schemaOk: boolean;
  schemaIssues: SchemaCheckIssue[];
  /** Schema 通过时的 `notCovered`；Schema 不通过时为 null。 */
  notCovered: boolean | null;
  answer: string | null;
  items: CitationValidationItem[];
  /** Schema 通过且（模型判定未覆盖，或全部引用条目通过）。 */
  passed: boolean;
  /** 整答级失败原因（Schema 失败为 `["schema_invalid"]`；定位失败为去重后的逐条原因）。 */
  failureReasonCodes: CitationFailureReason[];
}

function failedSchema(schemaIssues: SchemaCheckIssue[]): ValidationResult {
  return {
    schemaOk: false,
    schemaIssues,
    notCovered: null,
    answer: null,
    items: [],
    passed: false,
    failureReasonCodes: ["schema_invalid"],
  };
}

function checkCitation(
  index: number,
  citation: {
    claimText: string;
    citationId: string;
    quotedText: string;
    citedPage: number;
    rationale: string;
  },
  allowedChunkIds: ReadonlySet<string>,
  chunkById: ReadonlyMap<string, ValidationChunk>,
): CitationValidationItem {
  const citationIdInRetrieval = allowedChunkIds.has(citation.citationId);
  const chunk = chunkById.get(citation.citationId);
  if (!citationIdInRetrieval || chunk === undefined) {
    return {
      index,
      citationId: citation.citationId,
      claimText: citation.claimText,
      quotedText: citation.quotedText,
      citedPage: citation.citedPage,
      rationale: citation.rationale,
      checks: { citationIdInRetrieval: false, quotedTextLocated: false, pageMatches: false },
      failureReasonCodes: ["citation_id_not_in_retrieval"],
      expectedPage: null,
      charStart: null,
      charEnd: null,
      passed: false,
    };
  }

  const located = locateQuotedText({ chunkText: chunk.text, quotedText: citation.quotedText });
  if (!located.found) {
    return {
      index,
      citationId: citation.citationId,
      claimText: citation.claimText,
      quotedText: citation.quotedText,
      citedPage: citation.citedPage,
      rationale: citation.rationale,
      checks: { citationIdInRetrieval: true, quotedTextLocated: false, pageMatches: false },
      failureReasonCodes: ["quoted_text_not_found"],
      expectedPage: null,
      charStart: null,
      charEnd: null,
      passed: false,
    };
  }

  const resolved = resolveCitedPage({ pageSpans: chunk.pageSpans, charStart: located.charStart });
  const expectedPage = resolved?.expectedPage ?? null;
  const pageMatches = expectedPage !== null && expectedPage === citation.citedPage;
  const failureReasonCodes: CitationFailureReason[] = pageMatches ? [] : ["cited_page_mismatch"];
  return {
    index,
    citationId: citation.citationId,
    claimText: citation.claimText,
    quotedText: citation.quotedText,
    citedPage: citation.citedPage,
    rationale: citation.rationale,
    checks: { citationIdInRetrieval: true, quotedTextLocated: true, pageMatches },
    failureReasonCodes,
    expectedPage,
    charStart: located.charStart,
    charEnd: located.charEnd,
    passed: failureReasonCodes.length === 0,
  };
}

export function validateModelOutput(input: ValidateModelOutputInput): ValidationResult {
  const parsed = qaModelOutputSchema.safeParse(input.rawOutput);
  if (!parsed.success) {
    return failedSchema(
      parsed.error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        message: issue.message,
      })),
    );
  }

  const output = parsed.data;
  if (output.notCovered) {
    return {
      schemaOk: true,
      schemaIssues: [],
      notCovered: true,
      answer: output.answer,
      items: [],
      passed: true,
      failureReasonCodes: [],
    };
  }

  const allowed = new Set(input.allowedChunkIds);
  const chunkById = new Map<string, ValidationChunk>();
  for (const chunk of input.chunks) {
    if (!chunkById.has(chunk.chunkId)) {
      chunkById.set(chunk.chunkId, chunk);
    }
  }

  const items = output.citations.map((citation, index) =>
    checkCitation(index, citation, allowed, chunkById),
  );
  const failureReasonCodes: CitationFailureReason[] = [];
  for (const item of items) {
    for (const reason of item.failureReasonCodes) {
      if (!failureReasonCodes.includes(reason)) {
        failureReasonCodes.push(reason);
      }
    }
  }
  const passed = items.length > 0 && items.every((item) => item.passed);
  return {
    schemaOk: true,
    schemaIssues: [],
    notCovered: false,
    answer: output.answer,
    items,
    passed,
    failureReasonCodes,
  };
}
