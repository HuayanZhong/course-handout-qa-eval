import { describe, expect, it } from "vitest";

import {
  authSessionSchema,
  evalItemResultSchema,
  qaAskResponseSchema,
  qaCitationSchema,
  qaDroppedSummarySchema,
  qaRecordSchema,
  reportMetricSchema,
  reportSummarySchema,
} from "@handout/contracts";
import { exportPrintToPdfResultSchema, sourceLocateResultSchema } from "@handout/contracts/ipc";

import { fixtureSchemaCases } from "./factory";
import {
  FIXTURE_IDS,
  createFixtureDocxVersion,
  createFixtureDroppedSummary,
  createFixtureEvalItemResult,
  createFixtureErrorTypesMixed,
  createFixtureErrorTypesWithZeros,
  createFixturePreviewSourceResult,
  createFixtureQaAskResponse,
  createFixtureQaCitations,
  createFixtureQaRecord,
  createFixtureReportSummary,
  createFixtureSourceLocateResult,
  createFixtureSourceMissingVersion,
  createFixtureStructureBundle,
  createFixtureSucceededVersion,
} from "../../src/adapters/fixtures/fixture-data";

const cases = fixtureSchemaCases();

describe("合成夹具工厂：全 schema 校验", () => {
  it("覆盖 IPC / BFF / 报告契约的全部夹具 schema", () => {
    expect(cases.length).toBeGreaterThanOrEqual(80);
  });

  it.each(cases.map((entry) => [entry.name, entry] as const))(
    "%s 通过契约 schema",
    (_name, entry) => {
      expect(entry.schema.safeParse(entry.value).success).toBe(true);
    },
  );
});

describe("结构夹具：emoji / 辅助平面字符 / 跨页段落 / DOCX 逻辑页降级", () => {
  const pdfVersion = createFixtureSucceededVersion();
  const docxVersion = createFixtureDocxVersion();
  const bundle = createFixtureStructureBundle(pdfVersion);

  it("normalizedBodyText 仅由段落 text 以单个换行连接（不含章节标题）", () => {
    const { sequence, tree } = bundle;
    expect(sequence.normalizedBodyText).toBe(sequence.paragraphs.map((p) => p.text).join("\n"));
    const titles = tree.nodes.flatMap((node) => (node.title === null ? [] : [node.title]));
    expect(titles.length).toBeGreaterThan(0);
    expect(titles.some((title) => sequence.normalizedBodyText.includes(title))).toBe(false);
  });

  it("charStart / charEnd 按 Unicode 码点计数（emoji 与辅助平面字符各计 1）", () => {
    const { sequence } = bundle;
    const emojiParagraph = sequence.paragraphs[0]!;
    const astralParagraph = sequence.paragraphs[1]!;
    expect(emojiParagraph.text).toContain("😀");
    expect(astralParagraph.text).toContain("𠀀");
    for (const paragraph of sequence.paragraphs) {
      const codePointLength = Array.from(paragraph.text).length;
      expect(paragraph.charEnd - paragraph.charStart).toBe(codePointLength);
    }
    // 代理对：UTF-16 长度大于码点长度（证明夹具覆盖辅助平面字符而非按 UTF-16 计数）
    expect(emojiParagraph.text.length).toBeGreaterThan(Array.from(emojiParagraph.text).length);
    expect(astralParagraph.text.length).toBeGreaterThan(Array.from(astralParagraph.text).length);
  });

  it("跨页段落带多段 pageSegments（页号非降、首尾与段落区间一致）", () => {
    const crossPage = bundle.sequence.paragraphs[1]!;
    expect(crossPage.pageStart).toBe(1);
    expect(crossPage.pageEnd).toBe(2);
    expect(crossPage.pageSegments).toHaveLength(2);
    expect(crossPage.pageSegments?.[0]?.page).toBe(1);
    expect(crossPage.pageSegments?.[1]?.page).toBe(2);
    expect(crossPage.pageSegments?.[0]?.charEnd).toBe(crossPage.pageSegments?.[1]?.charStart);
  });

  it("DOCX 使用逻辑页口径，定位与原文预览均降级为 R4（不假报已定位）", () => {
    const docxBundle = createFixtureStructureBundle(docxVersion);
    expect(docxBundle.tree.pageIndexKind).toBe("docx_logical_page");

    const locate = createFixtureSourceLocateResult(
      { handoutVersionId: docxVersion.handoutVersionId, page: 2, charStart: 0, charEnd: 5 },
      docxVersion,
    );
    expect(locate.status).toBe("located_degraded");
    expect(locate.notice).toBeTruthy();
    expect(sourceLocateResultSchema.safeParse({ ...locate, notice: undefined }).success).toBe(
      false,
    );

    const preview = createFixturePreviewSourceResult(docxVersion, "node-paragraph-0001");
    expect(preview).toMatchObject({
      status: "opened_degraded",
      degraded: true,
      pageIndexKind: "docx_logical_page",
    });
    expect(preview.notice).toBeTruthy();
  });

  it("source:locate 四状态均为正常结果值（降级不是错误）", () => {
    const pdfFixture = createFixtureSucceededVersion();
    const missingVersion = createFixtureSourceMissingVersion();
    const located = createFixtureSourceLocateResult(
      { handoutVersionId: pdfFixture.handoutVersionId, page: 1, charStart: 0, charEnd: 5 },
      pdfFixture,
    );
    const sourceMissing = createFixtureSourceLocateResult(
      { handoutVersionId: missingVersion.handoutVersionId, page: 1, charStart: 0, charEnd: 5 },
      missingVersion,
    );
    const locateFailed = createFixtureSourceLocateResult(
      {
        handoutVersionId: pdfFixture.handoutVersionId,
        page: 1,
        quotedText: "未在合成讲义正文中的引用（夹具）",
      },
      pdfFixture,
    );
    expect([located.status, sourceMissing.status, locateFailed.status]).toEqual([
      "located",
      "source_missing",
      "locate_failed",
    ]);
    for (const result of [located, sourceMissing, locateFailed]) {
      expect(sourceLocateResultSchema.safeParse(result).success).toBe(true);
    }
  });
});

describe("问答夹具（v2.1：citations / droppedSummary / claimId，无 chunkId）", () => {
  const citations = createFixtureQaCitations(FIXTURE_IDS.versionPdf);

  it("citations 只有 citationId（无 chunkId），claimId 必填，locator 为码点口径", () => {
    for (const citation of citations) {
      expect("chunkId" in citation).toBe(false);
      expect(citation.claimId.length).toBeGreaterThan(0);
      expect(citation.citedPage).toBe(citation.pageRange.start);
      expect(citation.locator?.page).toBe(citation.citedPage);
      expect(citation.locator).toBeDefined();
      const locator = citation.locator!;
      expect(locator.charEnd - locator.charStart).toBe(Array.from(citation.quotedText).length);
    }
    // locator 码点范围在 normalizedBodyText 上精确切片为 quotedText（emoji / 辅助平面字符各计 1）
    const body = createFixtureStructureBundle(createFixtureSucceededVersion()).sequence
      .normalizedBodyText;
    const bodyPoints = Array.from(body);
    for (const citation of citations) {
      const locator = citation.locator!;
      expect(bodyPoints.slice(locator.charStart, locator.charEnd).join("")).toBe(
        citation.quotedText,
      );
    }
    // emoji 与辅助平面字符的 locator 码点范围与 UTF-16 长度不同
    expect(citations[0]!.quotedText).toContain("😀");
    expect(citations[1]!.quotedText).toContain("𠀀");
    expect(citations[0]!.quotedText.length).not.toBe(
      (citations[0]!.locator?.charEnd ?? 0) - (citations[0]!.locator?.charStart ?? 0),
    );
    // chunkId 不得回潮（strict 拒绝）
    expect(qaCitationSchema.safeParse({ ...citations[0], chunkId: "chunk-0001" }).success).toBe(
      false,
    );
    const { claimId: _omitted, ...withoutClaimId } = citations[0]!;
    expect(qaCitationSchema.safeParse(withoutClaimId).success).toBe(false);
  });

  it("droppedSummary.count === items.length，且 schema_invalid 不进入 items", () => {
    const dropped = createFixtureDroppedSummary(true);
    expect(dropped.count).toBe(dropped.items.length);
    expect(qaDroppedSummarySchema.safeParse({ ...dropped, count: dropped.count + 1 }).success).toBe(
      false,
    );
    expect(
      qaDroppedSummarySchema.safeParse({
        count: 1,
        items: [{ citationId: "chunk-0001", reason: "schema_invalid" }],
      }).success,
    ).toBe(false);
  });

  it("answered 与三类非 answered 的跨字段约束（HTTP 200 + outcome，非错误）", () => {
    const answered = createFixtureQaAskResponse({
      handoutVersionId: FIXTURE_IDS.versionPdf,
      outcome: "answered",
    });
    expect(qaAskResponseSchema.safeParse(answered).success).toBe(true);
    // droppedSummary.count > 0（V2 删除项）⇒ regeneratedCount 必须为 1
    expect(qaAskResponseSchema.safeParse({ ...answered, regeneratedCount: 0 }).success).toBe(false);
    expect(qaAskResponseSchema.safeParse({ ...answered, answer: null }).success).toBe(false);
    expect(qaAskResponseSchema.safeParse({ ...answered, citations: [] }).success).toBe(false);
    expect(
      qaAskResponseSchema.safeParse({
        ...answered,
        citations: [answered.citations[0], answered.citations[0]],
      }).success,
    ).toBe(false);

    for (const outcome of [
      "no_retrieval",
      "citation_check_failed",
      "model_judged_not_covered",
    ] as const) {
      const response = createFixtureQaAskResponse({
        handoutVersionId: FIXTURE_IDS.versionPdf,
        outcome,
      });
      expect(response.outcome).toBe(outcome);
      expect(response.answer).toBeNull();
      expect(response.citations).toEqual([]);
      expect(response.message).toBe("讲义未覆盖");
      expect(qaAskResponseSchema.safeParse(response).success).toBe(true);
      expect(qaAskResponseSchema.safeParse({ ...response, answer: "无引用正文" }).success).toBe(
        false,
      );
      expect(qaAskResponseSchema.safeParse({ ...response, citations }).success).toBe(false);
      const { message: _message, ...withoutMessage } = response;
      expect(qaAskResponseSchema.safeParse(withoutMessage).success).toBe(false);
    }

    // no_retrieval ⇒ regeneratedCount=0 且 droppedSummary.count=0
    const noRetrieval = createFixtureQaAskResponse({
      handoutVersionId: FIXTURE_IDS.versionPdf,
      outcome: "no_retrieval",
    });
    expect(
      qaAskResponseSchema.safeParse({
        ...noRetrieval,
        droppedSummary: createFixtureDroppedSummary(true),
      }).success,
    ).toBe(false);
    expect(qaAskResponseSchema.safeParse({ ...noRetrieval, regeneratedCount: 1 }).success).toBe(
      false,
    );
    // citation_check_failed ⇒ regeneratedCount=1
    const checkFailed = createFixtureQaAskResponse({
      handoutVersionId: FIXTURE_IDS.versionPdf,
      outcome: "citation_check_failed",
    });
    expect(qaAskResponseSchema.safeParse({ ...checkFailed, regeneratedCount: 0 }).success).toBe(
      false,
    );
    // 未知 / 缺失 outcome 不得当作成功响应
    expect(qaAskResponseSchema.safeParse({ ...answered, outcome: "unknown_outcome" }).success).toBe(
      false,
    );
    const { outcome: _droppedOutcome, ...withoutOutcome } = answered;
    expect(qaAskResponseSchema.safeParse(withoutOutcome).success).toBe(false);
  });

  it("QaRecord 为安全投影（不外泄 workspaceId / userId / configSnapshotId 等）", () => {
    const record = createFixtureQaRecord({
      handoutVersionId: FIXTURE_IDS.versionPdf,
      outcome: "answered",
    });
    expect(qaRecordSchema.safeParse(record).success).toBe(true);
    expect(Object.keys(record).toSorted()).toEqual(
      [
        "answer",
        "citations",
        "createdAt",
        "handoutVersionId",
        "outcome",
        "qaRecordId",
        "question",
        "regeneratedCount",
      ].toSorted(),
    );
    expect(
      qaRecordSchema.safeParse({ ...record, workspaceId: FIXTURE_IDS.workspace }).success,
    ).toBe(false);
    expect(
      qaRecordSchema.safeParse({ ...record, configSnapshotId: FIXTURE_IDS.configSnapshot }).success,
    ).toBe(false);
  });
});

describe("报告夹具：0 / 1 / null 边界、ratio = count / sampleSize、无样本 [] vs 有样本含 0", () => {
  it("mean / confidenceInterval / ratio 覆盖 0、1、null，越界拒绝", () => {
    const metrics = createFixtureReportSummary({ hasSample: true }).metrics;
    const means = metrics.map((metric) => metric.mean);
    expect(means).toContain(0);
    expect(means).toContain(1);
    expect(means).toContain(null);
    expect(metrics.some((metric) => metric.confidenceInterval === null)).toBe(true);
    expect(metrics.some((metric) => metric.confidenceInterval?.confidenceLevel === 0.95)).toBe(
      true,
    );
    expect(reportMetricSchema.safeParse({ ...metrics[0], mean: 75 }).success).toBe(false);
    expect(reportMetricSchema.safeParse({ ...metrics[0], mean: -0.01 }).success).toBe(false);
    expect(
      reportMetricSchema.safeParse({
        ...metrics[0],
        confidenceInterval: { lower: 0.8, upper: 0.5 },
      }).success,
    ).toBe(false);
    expect(
      reportMetricSchema.safeParse({
        ...metrics[0],
        confidenceInterval: { lower: 0.1, upper: 0.9, confidenceLevel: 95 },
      }).success,
    ).toBe(false);
  });

  it("无样本（sampleSize=0）→ 5 类错误类型仍齐全且 count=0、ratio=null；有样本含 0 → ratio=0", () => {
    const noSample = createFixtureReportSummary({ hasSample: false });
    expect(noSample.sampleSize).toBe(0);
    expect(noSample.errorTypes).toHaveLength(5);
    for (const stat of noSample.errorTypes) {
      expect(stat.count).toBe(0);
      expect(stat.ratio).toBeNull();
    }
    expect(noSample.metrics.every((metric) => metric.mean === null)).toBe(true);
    expect(noSample.outcomeDistribution.every((entry) => entry.count === 0)).toBe(true);
    expect(noSample.outcomeDistribution.every((entry) => entry.ratio === null)).toBe(true);
    expect(reportSummarySchema.safeParse(noSample).success).toBe(true);

    // sampleSize=0 时 ratio 必须为 null（不得用 0 冒充）
    const zeroStatsWithSampleSize = createFixtureErrorTypesWithZeros();
    expect(
      reportSummarySchema.safeParse({
        ...noSample,
        errorTypes: zeroStatsWithSampleSize,
      }).success,
    ).toBe(false);

    const withSample = createFixtureReportSummary({ hasSample: true });
    expect(withSample.sampleSize).toBe(10);
    expect(withSample.errorTypes).toHaveLength(5);
    const zeroStats = createFixtureErrorTypesWithZeros();
    expect(zeroStats).toHaveLength(5);
    for (const stat of zeroStats) {
      expect(stat.count).toBe(0);
      expect(stat.ratio).toBe(0);
    }

    const mixed = createFixtureErrorTypesMixed();
    for (const stat of mixed) {
      expect(stat.ratio).toBe(stat.count / 10);
    }
    // ratio ≠ count / sampleSize 拒绝
    expect(
      reportSummarySchema.safeParse({
        ...withSample,
        errorTypes: withSample.errorTypes.map((stat, index) =>
          index === 2 ? { ...stat, ratio: 0.5 } : stat,
        ),
      }).success,
    ).toBe(false);
  });

  it("EvalItemResult：citations 复用 QaCitation、evalValidationRecords、预留可选字段与 chunks 定位摘要", () => {
    const item = createFixtureEvalItemResult({ outcome: "answered", withOptionalTrace: true });
    expect(item.citations[0]?.claimId).toBeTruthy();
    expect("chunkId" in (item.citations[0] ?? {})).toBe(false);
    expect(item.evalValidationRecords.length).toBeGreaterThan(0);
    expect(item.goldChunks?.[0]?.chunkId).toBe("chunk-gold-0001");
    expect(item.retrievedChunks?.[0]?.chunkId).toBe("chunk-0001");
    expect(evalItemResultSchema.safeParse(item).success).toBe(true);

    // 三个预留字段可整体省略
    const withoutTrace = createFixtureEvalItemResult({
      outcome: "answered",
      withOptionalTrace: false,
    });
    expect("goldChunks" in withoutTrace).toBe(false);
    expect("retrievedChunks" in withoutTrace).toBe(false);
    expect(evalItemResultSchema.safeParse(withoutTrace).success).toBe(true);

    // chunks[] 为可选片段定位摘要；未知字段被 strict 拒绝
    const withChunks = evalItemResultSchema.parse({
      ...item,
      itemOrder: 1,
      chunks: [
        {
          chunkId: "chunk-0001",
          handoutVersionId: FIXTURE_IDS.versionPdf,
          headingPath: ["第 1 章 线性表（合成样例）"],
          pageRange: { start: 1, end: 1 },
          charStart: 0,
          charEnd: 11,
        },
      ],
    });
    expect(withChunks.chunks?.[0]?.chunkId).toBe("chunk-0001");
    expect(evalItemResultSchema.safeParse({ ...item, extra: 1 }).success).toBe(false);
    // 旧字段名 validationRecords 不再生效（缺少必填 evalValidationRecords）
    const { evalValidationRecords: _removed, ...withoutValidation } = item;
    expect(
      evalItemResultSchema.safeParse({ ...withoutValidation, validationRecords: [] }).success,
    ).toBe(false);

    // 空明细合法；answered 必须 answer 非空且 citations 非空；非 answered 必须 answer=null、citations=[]
    expect(evalItemResultSchema.safeParse({ ...item, evalValidationRecords: [] }).success).toBe(
      true,
    );
    expect(evalItemResultSchema.safeParse({ ...item, answer: null }).success).toBe(false);
    expect(evalItemResultSchema.safeParse({ ...item, citations: [] }).success).toBe(false);
    const notCovered = createFixtureEvalItemResult({
      outcome: "no_retrieval",
      withOptionalTrace: true,
    });
    expect(evalItemResultSchema.safeParse(notCovered).success).toBe(true);
    expect(evalItemResultSchema.safeParse({ ...notCovered, answer: "无引用正文" }).success).toBe(
      false,
    );
    expect(
      evalItemResultSchema.safeParse({
        ...notCovered,
        citations: createFixtureQaCitations(FIXTURE_IDS.versionPdf),
      }).success,
    ).toBe(false);
  });
});

describe("其它契约边界（夹具层）", () => {
  it("AuthSession：reason 仅允许出现在 unavailable", () => {
    expect(
      authSessionSchema.safeParse({
        status: "authenticated",
        reason: "READ_FAILED",
        user: { id: FIXTURE_IDS.user },
        workspace: { id: FIXTURE_IDS.workspace },
      }).success,
    ).toBe(false);
    expect(
      authSessionSchema.safeParse({
        status: "unavailable",
        reason: "READ_FAILED",
        user: null,
        workspace: null,
      }).success,
    ).toBe(true);
  });

  it("export:printToPdf 结果 fileName 不含路径分隔符，saved 必带 fileName", () => {
    expect(
      exportPrintToPdfResultSchema.safeParse({ status: "saved", fileName: "报告.pdf" }).success,
    ).toBe(true);
    expect(
      exportPrintToPdfResultSchema.safeParse({ status: "saved", fileName: "C:\\tmp\\报告.pdf" })
        .success,
    ).toBe(false);
    expect(exportPrintToPdfResultSchema.safeParse({ status: "saved" }).success).toBe(false);
    expect(exportPrintToPdfResultSchema.safeParse({ status: "cancelled" }).success).toBe(true);
  });
});
