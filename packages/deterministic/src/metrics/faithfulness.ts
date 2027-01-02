/**
 * 回答忠实度断言单元构建与聚合（模块 4，REQ-M4-001 F-12 / F-13 / AC-13）。
 *
 * - 断言单元 = 保留引用对 `claimText` 经 `faithfulness-assertion-v1` 规范化去空白后去重
 *   （`\s+` 折叠为单个半角空格并 trim，首次出现顺序）；同一断言对应多条引用合并为 1 个断言；
 * - 纯函数、零 I/O、不读时钟 / 随机 / 环境变量 / locale。
 */

export const FAITHFULNESS_ASSERTION_VERSION = "faithfulness-assertion-v1" as const;

export interface FaithfulnessCitationInput {
  claimText: string;
  citationId: string;
}

export interface FaithfulnessAssertion {
  /** 0 起始断言序号（与模型输出 `assertionIndex` 对应）。 */
  assertionIndex: number;
  /** 规范化后的断言文本（去重键）。 */
  assertionText: string;
  /** 该断言对应的引用编号（按首次出现顺序去重）。 */
  citationIds: string[];
}

/** 规范化断言文本：`\s+` 折叠为单个空格 + trim。 */
export function normalizeAssertionText(claimText: string): string {
  return claimText.replace(/\s+/gu, " ").trim();
}

/**
 * 由保留的结论—引用对构建去重断言序列（首次出现顺序；同断言多引用合并）。
 */
export function buildFaithfulnessAssertions(
  citations: readonly FaithfulnessCitationInput[],
): FaithfulnessAssertion[] {
  const assertionByText = new Map<string, FaithfulnessAssertion>();
  const assertions: FaithfulnessAssertion[] = [];
  for (const citation of citations) {
    const assertionText = normalizeAssertionText(citation.claimText);
    if (assertionText.length === 0) {
      continue;
    }
    let assertion = assertionByText.get(assertionText);
    if (assertion === undefined) {
      assertion = {
        assertionIndex: assertions.length,
        assertionText,
        citationIds: [],
      };
      assertionByText.set(assertionText, assertion);
      assertions.push(assertion);
    }
    if (!assertion.citationIds.includes(citation.citationId)) {
      assertion.citationIds.push(citation.citationId);
    }
  }
  return assertions;
}

export interface FaithfulnessAggregate {
  assertionCount: number;
  groundedCount: number;
  /** grounded 断言占比；无断言时为 `null`。 */
  groundedRate: number | null;
}

/** 聚合断言级忠实度结果（纯计数 / 比率）。 */
export function aggregateFaithfulness(
  results: readonly { grounded: boolean }[],
): FaithfulnessAggregate {
  let groundedCount = 0;
  for (const result of results) {
    if (result.grounded) {
      groundedCount += 1;
    }
  }
  const assertionCount = results.length;
  return {
    assertionCount,
    groundedCount,
    groundedRate: assertionCount === 0 ? null : groundedCount / assertionCount,
  };
}
