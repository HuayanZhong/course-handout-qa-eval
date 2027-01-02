/** 模块 4 评测契约测试夹具（合成数据，不含真实讲义 / 密钥）。 */

export const TS = "2027-01-02T00:00:00.000Z";

export function uuid(n: number): string {
  return `${String(n).padStart(8, "0")}-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

export const HASH_A = "a".repeat(64);
export const HASH_B = "b".repeat(64);
export const HASH_C = "c".repeat(64);
export const HASH_D = "d".repeat(64);
export const HASH_E = "e".repeat(64);
export const HASH_F = "f".repeat(64);

export const FIXED_CHUNK_ID = "fchk_0123456789abcdef";
export const STRUCTURE_CHUNK_ID = "chk_0123456789abcdef";

export function validRetrieval(overrides: Record<string, unknown> = {}) {
  return {
    topK: 8,
    vectorCandidateLimit: 30,
    ftsCandidateLimit: 30,
    fusionTopN: 20,
    rrfK: 60,
    compositeAlpha: 0.7,
    compositeBeta: 0.3,
    minVectorSimilarity: 0.35,
    rerankEnabled: false,
    rerankTopN: 20,
    rerankModelVersion: null,
    queryRewriteEnabled: false,
    embeddingModelVersion: "qwen3-embedding-8b",
    tokenizerVersion: "handout-fts-v1",
    embeddingTimeoutMs: 15000,
    rerankTimeoutMs: 30000,
    queryRewriteTimeoutMs: 15000,
    ...overrides,
  };
}

export function validQa(overrides: Record<string, unknown> = {}) {
  return {
    promptVersion: "qa/v1",
    generationModelVersion: "deepseek-v4.1-flash",
    generationTimeoutMs: 60000,
    maxTransportRetries: 0,
    transportRetryBackoffMs: 500,
    queryRewriteModelVersion: null,
    queryRewritePromptVersion: null,
    ...overrides,
  };
}

export function validSplitStructureAware(overrides: Record<string, unknown> = {}) {
  return {
    mode: "structure_aware",
    minChars: 600,
    maxChars: 800,
    overlapChars: 0,
    algorithmVersion: "split-v1",
    ruleVersions: {
      sentenceBoundary: "sentence-v1",
      visibleChar: "visible-v1",
      grapheme: "grapheme-v1",
      oversizeSplit: "oversize-v1",
      chunkId: "chunkid-v1",
    },
    ...overrides,
  };
}

export function validSplitFixedLength(overrides: Record<string, unknown> = {}) {
  return {
    mode: "fixed_length",
    chunkSize: 800,
    overlapChars: 100,
    algorithmVersion: "baseline-fixed-v1",
    ruleVersions: {
      visibleChar: "visible-v1",
      grapheme: "grapheme-v1",
    },
    ...overrides,
  };
}

export function validEvaluationConfig(overrides: Record<string, unknown> = {}) {
  return {
    ciMethod: "bootstrap",
    confidenceLevel: 0.95,
    bootstrapResamples: 1000,
    bootstrapSeed: 42,
    minSampleSizeForCi: 2,
    supportJudgeModelVersion: "deepseek-v4.1-flash",
    faithfulnessModelVersion: "deepseek-v4.1-flash",
    supportJudgePromptVersion: "supportJudge/v1",
    faithfulnessPromptVersion: "faithfulness/v1",
    ...overrides,
  };
}

export function validPromptBindings(overrides: Record<string, unknown> = {}) {
  return {
    qa: { version: "qa/v1", contentHash: HASH_A },
    regenerate: { version: "regenerate/v1", contentHash: HASH_B },
    queryRewrite: null,
    supportJudge: { version: "supportJudge/v1", contentHash: HASH_C },
    faithfulness: { version: "faithfulness/v1", contentHash: HASH_D },
    ...overrides,
  };
}

export function validSnapshotContent(overrides: Record<string, unknown> = {}) {
  return {
    config: {
      split: validSplitStructureAware(),
      retrieval: validRetrieval(),
      qa: validQa(),
      evaluation: validEvaluationConfig(),
    },
    promptBindings: validPromptBindings(),
    ...overrides,
  };
}

export function validVersions(overrides: Record<string, unknown> = {}) {
  return {
    datasetVersionId: uuid(1),
    configContentHash: HASH_D,
    split: validSplitStructureAware(),
    models: {
      generationModelVersion: "deepseek-v4.1-flash",
      supportJudgeModelVersion: "deepseek-v4.1-flash",
      faithfulnessModelVersion: "deepseek-v4.1-flash",
      embeddingModelVersion: "qwen3-embedding-8b",
      queryRewriteModelVersion: null,
      rerankEnabled: false,
      rerankModelVersion: null,
    },
    promptBindings: validPromptBindings(),
    tokenizerVersion: "handout-fts-v1",
    evaluation: validEvaluationConfig(),
    commit: "unknown",
    ...overrides,
  };
}

export function validHandoutBindings(overrides: Record<string, unknown> = {}) {
  return {
    [uuid(20)]: { normalizedBodyDigest: HASH_E, structureVersion: 1 },
    ...overrides,
  };
}

export function validBatch(overrides: Record<string, unknown> = {}) {
  return {
    id: uuid(10),
    workspaceId: uuid(11),
    datasetVersionId: uuid(1),
    configSnapshotId: uuid(2),
    configSnapshotHash: HASH_D,
    experimentId: null,
    label: null,
    state: "queued",
    totalItems: 2,
    processedItems: 0,
    succeededItems: 0,
    failedItems: 0,
    errorCode: null,
    failureReason: null,
    failedStage: null,
    splitSummary: validSplitStructureAware(),
    versions: validVersions(),
    handoutBindings: validHandoutBindings(),
    createdBy: uuid(12),
    createdAt: TS,
    startedAt: null,
    completedAt: null,
    updatedAt: TS,
    ...overrides,
  };
}

export function validBatchItem(overrides: Record<string, unknown> = {}) {
  return {
    id: uuid(30),
    workspaceId: uuid(11),
    batchId: uuid(10),
    evalItemId: uuid(31),
    itemId: "item-1",
    itemOrder: 1,
    status: "pending",
    requestId: null,
    attemptCount: 0,
    errorCode: null,
    failureReason: null,
    qaRecordId: null,
    validationRecordId: null,
    evaluationResultId: null,
    lockedAt: null,
    startedAt: null,
    completedAt: null,
    updatedAt: TS,
    ...overrides,
  };
}

export function validChunkMeta(overrides: Record<string, unknown> = {}) {
  return {
    normalizedBodyDigest: HASH_E,
    structureVersion: null,
    structureContentHash: null,
    ruleVersions: { visibleChar: "visible-v1", grapheme: "grapheme-v1" },
    pageStatus: "unavailable",
    pageStart: null,
    pageEnd: null,
    pageSpans: null,
    pageUnavailableReason: "PAGE_INFO_UNAVAILABLE",
    ...overrides,
  };
}

export function validChunk(overrides: Record<string, unknown> = {}) {
  return {
    id: uuid(40),
    workspaceId: uuid(11),
    batchId: uuid(10),
    handoutVersionId: uuid(20),
    chunkId: FIXED_CHUNK_ID,
    orderIndex: 1,
    text: "课程讲义正文",
    charStart: 0,
    charEnd: 6,
    charCount: 6,
    splitMode: "fixed_length",
    algorithmVersion: "baseline-fixed-v1",
    chunkMeta: validChunkMeta(),
    embeddingModelVersion: "qwen3-embedding-8b",
    tokenizerVersion: "handout-fts-v1",
    indexStatus: "ready",
    createdAt: TS,
    ...overrides,
  };
}

export function validGoldMapping(overrides: Record<string, unknown> = {}) {
  return {
    anchors: [
      {
        anchorIndex: 0,
        chunkIds: [FIXED_CHUNK_ID],
        chunkCharRanges: [{ chunkId: FIXED_CHUNK_ID, charStart: 0, charEnd: 6 }],
      },
    ],
    anchorCount: 1,
    ...overrides,
  };
}

export function validMetricComponents(overrides: Record<string, unknown> = {}) {
  return {
    pairCount: 1,
    goldHitPairCount: 1,
    anchorCount: 1,
    coveredAnchorCount: 1,
    topKHit: true,
    firstGoldChunkRank: 1,
    assertionCount: 1,
    groundedAssertionCount: 1,
    notCoveredQuestion: false,
    ...overrides,
  };
}

export function validPairSummary(overrides: Record<string, unknown> = {}) {
  return {
    citationPairCount: 1,
    goldHitPairCount: 1,
    coveredAnchorCount: 1,
    resolvedSupportCounts: {
      fully_supported: 1,
      partially_supported: 0,
      not_supported: 0,
    },
    sourceCounts: { model_prejudgment: 1, human_review: 0, arbitration: 0 },
    fingerprintMismatchCount: 0,
    unresolvedArbitrationCount: 0,
    insufficientAnnotationCount: 0,
    ...overrides,
  };
}

export function validItemResult(overrides: Record<string, unknown> = {}) {
  return {
    evaluationResultId: uuid(50),
    batchId: uuid(10),
    evalItemId: uuid(31),
    itemId: "item-1",
    itemOrder: 1,
    outcome: "answered",
    qaRecordId: uuid(51),
    validationRecordId: uuid(52),
    goldMapping: validGoldMapping(),
    pairSummary: validPairSummary(),
    assertionSummary: { assertionCount: 1, groundedCount: 1 },
    errorTypes: [],
    metricComponents: validMetricComponents(),
    refusalCorrect: false,
    versions: validVersions(),
    createdAt: TS,
    ...overrides,
  };
}

export function validAnnotationSummary(overrides: Record<string, unknown> = {}) {
  return {
    annotatorCount: 0,
    validAnnotations: [],
    fingerprintMismatchCount: 0,
    adjudicated: false,
    adjudicationLevel: null,
    ...overrides,
  };
}

export function validPairResult(overrides: Record<string, unknown> = {}) {
  return {
    citationPairIndex: 0,
    citationPairFingerprint: HASH_F,
    claimId: "claim-1",
    citationId: FIXED_CHUNK_ID,
    goldHit: true,
    coveredAnchorIndices: [0],
    pageMatches: true,
    modelSupportLevel: "fully_supported",
    modelSupportReason: "所引片段直接支持结论",
    modelCall: {
      modelVersion: "deepseek-v4.1-flash",
      promptVersion: "supportJudge/v1",
      promptContentHash: HASH_B,
    },
    annotationSummary: validAnnotationSummary(),
    resolvedSupportLevel: "fully_supported",
    resolvedSource: "model_prejudgment",
    unresolvedArbitration: false,
    insufficientAnnotation: false,
    ...overrides,
  };
}

export function validFaithfulnessAssertion(overrides: Record<string, unknown> = {}) {
  return {
    assertionIndex: 0,
    assertionText: "结论一",
    citationIds: [FIXED_CHUNK_ID],
    grounded: true,
    supportingCitationIds: [FIXED_CHUNK_ID],
    source: "model_prejudgment",
    modelVersion: "deepseek-v4.1-flash",
    promptVersion: "faithfulness/v1",
    promptContentHash: HASH_C,
    ...overrides,
  };
}

export function validValidationRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: uuid(60),
    workspaceId: uuid(11),
    batchId: uuid(10),
    itemId: "item-1",
    evalItemId: uuid(31),
    qaRecordId: uuid(51),
    validationRecordId: uuid(52),
    outcome: "answered",
    regeneratedCount: 0,
    generationCallCount: 1,
    schemaChecks: [{ attempt: 1, schemaOk: true, issues: [] }],
    citationChecks: [
      {
        attempt: 1,
        index: 0,
        citationId: FIXED_CHUNK_ID,
        claimText: "结论一",
        citationIdInRetrieval: true,
        quotedTextLocated: true,
        citedPage: 1,
        pageMatches: true,
        failureReasons: [],
        kept: true,
      },
    ],
    citationPairResults: [validPairResult()],
    faithfulnessResults: [validFaithfulnessAssertion()],
    errorTypes: [],
    refusalCorrect: false,
    modelCallCounts: { generation: 1, queryRewrite: 0, supportJudge: 1, faithfulness: 1 },
    itemAttemptCount: 1,
    versions: validVersions(),
    createdAt: TS,
    ...overrides,
  };
}

function validMetric(overrides: Record<string, unknown> = {}) {
  return {
    value: 1,
    sampleSizeItems: 1,
    sampleSizeUnits: 1,
    confidenceLevel: 0.95,
    ciMethod: "bootstrap",
    ciLower: 1,
    ciUpper: 1,
    ...overrides,
  };
}

export function validSummary(overrides: Record<string, unknown> = {}) {
  return {
    metrics: {
      citation_precision: validMetric(),
      citation_recall: validMetric(),
      citation_f1: validMetric(),
      support_rate: validMetric(),
      unsupported_citation_rate: validMetric({ value: 0, ciLower: 0, ciUpper: 0 }),
      partially_supported_rate: validMetric({ value: 0, ciLower: 0, ciUpper: 0 }),
      retrieval_hit_rate: validMetric(),
      mrr: validMetric(),
      answer_faithfulness: validMetric(),
    },
    outcomeCounts: {
      answered: 1,
      no_retrieval: 0,
      citation_check_failed: 0,
      model_judged_not_covered: 0,
    },
    outcomeProportions: {
      answered: 1,
      no_retrieval: 0,
      citation_check_failed: 0,
      model_judged_not_covered: 0,
    },
    supportSourceCounts: { model_prejudgment: 1, human_review: 0, arbitration: 0 },
    supportSourceProportions: { model_prejudgment: 1, human_review: 0, arbitration: 0 },
    modelHumanAgreement: { agreementCount: 0, humanGoldCount: 0, agreementRate: null },
    fingerprintMismatchCount: 0,
    unresolvedArbitrationCount: 0,
    insufficientAnnotationCount: 0,
    refusal: {
      notCoveredItemCount: 0,
      correctRefusalCount: 0,
      incorrectAnswerCount: 0,
      refusalAccuracy: null,
    },
    errorTypeCounts: {
      evidence_not_retrieved: 0,
      retrieved_not_cited: 0,
      wrong_page_citation: 0,
      cited_chunk_does_not_support: 0,
      answer_omits_evidence: 0,
    },
    failureCaseIndex: [],
    evaluatedItems: 1,
    failedItems: 0,
    totalItems: 1,
    versions: validVersions(),
    resultDigest: "1".repeat(64),
    ...overrides,
  };
}

export function validTracePayload(overrides: Record<string, unknown> = {}) {
  return {
    stage: "evaluation",
    batchId: uuid(10),
    itemId: "item-1",
    attempt: 1,
    versions: validVersions(),
    durationMs: 120,
    modelCallCounts: { generation: 1, queryRewrite: 0, supportJudge: 1, faithfulness: 1 },
    summary: {
      outcome: "answered",
      components: validMetricComponents(),
      errorTypes: [],
      refusalCorrect: false,
    },
    ...overrides,
  };
}

export function validProgressPayload(overrides: Record<string, unknown> = {}) {
  return {
    batchId: uuid(10),
    state: "running",
    totalItems: 4,
    processedItems: 2,
    succeededItems: 2,
    failedItems: 0,
    updatedAt: TS,
    ...overrides,
  };
}
