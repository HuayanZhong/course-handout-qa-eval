import { describe, expect, it } from "vitest";

import {
  AUTH_SESSION_STATUS_COPY,
  ERROR_TYPE_COPY,
  EVAL_BATCH_STATUS_COPY,
  INDEX_STATUS_COPY,
  METRIC_KEY_COPY,
  OUTCOME_COPY,
  QUESTION_TYPE_COPY,
  SUPPORT_LEVEL_COPY,
  SYNC_STATE_COPY,
  SYNC_TOGGLE_COPY,
  UNKNOWN_OUTCOME_COPY,
  UNKNOWN_STATUS_COPY,
  VERSION_STATUS_COPY,
  getAuthSessionStatusCopy,
  getErrorTypeCopy,
  getEvalBatchStatusCopy,
  getIndexStatusCopy,
  getMetricKeyCopy,
  getOutcomeCopy,
  getQuestionTypeCopy,
  getSupportLevelCopy,
  getSyncStateCopy,
  getSyncToggleCopy,
  getVersionStatusCopy,
} from "../../src/lib/status-copy";

describe("status-copy 状态文案唯一映射（§3.5.4）", () => {
  it("解析状态 versionStatus 文案与未知枚举「未知状态」", () => {
    expect(getVersionStatusCopy("pending").label).toBe("待解析");
    expect(getVersionStatusCopy("parsing").label).toBe("解析中");
    expect(getVersionStatusCopy("succeeded").label).toBe("解析成功");
    expect(getVersionStatusCopy("failed").label).toBe("解析失败");
    expect(getVersionStatusCopy("cancelled").label).toBe("已取消");
    expect(VERSION_STATUS_COPY.succeeded.tone).toBe("success");
    expect(getVersionStatusCopy("parseStatus").label).toBe("未知状态");
    expect(getVersionStatusCopy(null).label).toBe("未知状态");
    expect(getVersionStatusCopy(undefined).label).toBe("未知状态");
    expect(getVersionStatusCopy("__proto__").label).toBe("未知状态");
  });

  it("同步状态 / 索引状态 / 同步开关 / 账号 / 批次 / 支持度 / 错误类型 / 问题类型 / 指标文案", () => {
    expect(SYNC_STATE_COPY).toMatchObject({
      not_synced: { label: "未同步" },
      pending: { label: "待同步" },
      syncing: { label: "同步中" },
      synced: { label: "已同步" },
      failed: { label: "同步失败" },
      stale: { label: "同步已过期" },
    });
    expect(Object.keys(SYNC_STATE_COPY)).toHaveLength(6);
    // 旧值 / 未知输入不进映射，统一回退「未知状态」
    expect(getSyncStateCopy("unknown").label).toBe("未知状态");
    expect(getSyncStateCopy("mystery").label).toBe("未知状态");

    expect(INDEX_STATUS_COPY).toMatchObject({
      absent: { label: "未建索引" },
      pendingIndex: { label: "索引待建" },
      ready: { label: "索引就绪" },
      failed: { label: "索引失败" },
    });
    expect(Object.keys(INDEX_STATUS_COPY)).toHaveLength(4);
    expect(getIndexStatusCopy("not_indexed").label).toBe("未知状态");
    expect(getIndexStatusCopy("unknown").label).toBe("未知状态");
    expect(getIndexStatusCopy("bogus").label).toBe("未知状态");

    expect(getSyncToggleCopy("on").label).toBe("同步已开启");
    expect(getSyncToggleCopy("off").label).toBe("同步已关闭");
    expect(getSyncToggleCopy("unknown").label).toBe("状态未知（未接入）");
    expect(SYNC_TOGGLE_COPY.on.tone).toBe("success");

    expect(getAuthSessionStatusCopy("authenticated").label).toBe("已登录");
    expect(getAuthSessionStatusCopy("anonymous").label).toBe("未登录");
    expect(getAuthSessionStatusCopy("unavailable").label).toBe("状态未知");
    expect(getAuthSessionStatusCopy("expired").label).toBe("未知状态");

    expect(EVAL_BATCH_STATUS_COPY).toMatchObject({
      queued: { label: "排队中" },
      running: { label: "运行中" },
      completed: { label: "已完成" },
      partially_failed: { label: "部分失败" },
      failed: { label: "失败" },
      cancelled: { label: "已取消" },
    });
    expect(getEvalBatchStatusCopy("state").label).toBe("未知状态");

    expect(SUPPORT_LEVEL_COPY).toMatchObject({
      fully_supported: { label: "完全支持" },
      partially_supported: { label: "部分支持" },
      not_supported: { label: "不支持" },
    });
    expect(getSupportLevelCopy("unknown").label).toBe("未知状态");

    expect(ERROR_TYPE_COPY).toMatchObject({
      evidence_not_retrieved: { label: "未检索到证据" },
      retrieved_not_cited: { label: "检索到但未引用" },
      wrong_page_citation: { label: "引用页码错误" },
      cited_chunk_does_not_support: { label: "引用片段不支持结论" },
      answer_omits_evidence: { label: "回答遗漏证据" },
    });
    expect(getErrorTypeCopy("other").label).toBe("未知状态");

    expect(getQuestionTypeCopy("factual_query").label).toBe("事实查询");
    expect(getQuestionTypeCopy("concept_definition").label).toBe("概念定义");
    expect(getQuestionTypeCopy("process_explanation").label).toBe("过程解释");
    expect(getQuestionTypeCopy("comparative_analysis").label).toBe("对比分析");
    expect(getQuestionTypeCopy("cross_chapter_synthesis").label).toBe("跨章节综合");
    expect(getQuestionTypeCopy("not_covered_by_handout").label).toBe("讲义未覆盖");
    expect(getQuestionTypeCopy("x").label).toBe("未知状态");

    expect(getMetricKeyCopy("citation_precision").label).toBe("引用精确率");
    expect(getMetricKeyCopy("citation_recall").label).toBe("引用召回率");
    expect(getMetricKeyCopy("citation_f1").label).toBe("引用 F1");
    expect(getMetricKeyCopy("support_rate").label).toBe("支持率");
    expect(getMetricKeyCopy("unsupported_citation_rate").label).toBe("无依据引用率");
    expect(getMetricKeyCopy("retrieval_hit_rate").label).toBe("检索命中率");
    expect(getMetricKeyCopy("mrr").label).toBe("MRR");
    expect(getMetricKeyCopy("answer_faithfulness").label).toBe("回答忠实度");
    expect(Object.keys(METRIC_KEY_COPY)).toHaveLength(8);
    expect(getMetricKeyCopy("bogus").label).toBe("未知状态");
  });

  it("outcome 四值：answered 为已回答，其余为「讲义未覆盖」，未知为异常提示", () => {
    expect(getOutcomeCopy("answered").label).toBe("已回答");
    expect(getOutcomeCopy("no_retrieval").label).toBe("讲义未覆盖");
    expect(getOutcomeCopy("citation_check_failed").label).toBe("讲义未覆盖");
    expect(getOutcomeCopy("model_judged_not_covered").label).toBe("讲义未覆盖");
    expect(Object.keys(OUTCOME_COPY)).toHaveLength(4);
    expect(getOutcomeCopy("missing")).toEqual(UNKNOWN_OUTCOME_COPY);
    expect(getOutcomeCopy("missing").label).toBe("响应状态未知，请重试");
    expect(getOutcomeCopy(undefined)).toBe(UNKNOWN_OUTCOME_COPY);
  });

  it("未知状态常量与每个文案都带图标 + 语义色（三通道，不只靠颜色）", () => {
    expect(UNKNOWN_STATUS_COPY.label).toBe("未知状态");
    const allCopies = [
      ...Object.values(VERSION_STATUS_COPY),
      ...Object.values(SYNC_STATE_COPY),
      ...Object.values(INDEX_STATUS_COPY),
      ...Object.values(SYNC_TOGGLE_COPY),
      ...Object.values(AUTH_SESSION_STATUS_COPY),
      ...Object.values(EVAL_BATCH_STATUS_COPY),
      ...Object.values(SUPPORT_LEVEL_COPY),
      ...Object.values(ERROR_TYPE_COPY),
      ...Object.values(QUESTION_TYPE_COPY),
      ...Object.values(METRIC_KEY_COPY),
      ...Object.values(OUTCOME_COPY),
    ];
    for (const copy of allCopies) {
      expect(copy.label.length).toBeGreaterThan(0);
      expect(copy.icon).toBeDefined();
      expect(["neutral", "muted", "info", "success", "warning", "danger"]).toContain(copy.tone);
    }
  });
});
