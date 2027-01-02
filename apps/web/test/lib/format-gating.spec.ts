import { describe, expect, it } from "vitest";

import { toDisplayAppError } from "../../src/lib/app-error-display";
import { CHART_PALETTE, chartColorAt } from "../../src/lib/chart-palette";
import {
  MISSING_VALUE_LABEL,
  NO_DATA_LABEL,
  formatConfidenceInterval,
  formatCount,
  formatDateTime,
  formatRatioPercent,
  formatSampleSize,
} from "../../src/lib/format";
import {
  canReadCloudKnowledgeBaseStatus,
  evaluateCloudGate,
  evaluateQaGate,
  type CloudGateInput,
} from "../../src/lib/gating";

const ALLOWED_INPUT: CloudGateInput = {
  online: true,
  sync: { switch: "on", availability: "available" },
  session: { status: "authenticated" },
};

describe("format 展示口径（0–1 比例转百分比，缺失显示「未提供」）", () => {
  it("比例格式化覆盖 0 / 1 / null / NaN", () => {
    expect(formatRatioPercent(0)).toBe("0.0%");
    expect(formatRatioPercent(1)).toBe("100.0%");
    expect(formatRatioPercent(0.8)).toBe("80.0%");
    expect(formatRatioPercent(0.856, 0)).toBe("86%");
    expect(formatRatioPercent(null)).toBe(MISSING_VALUE_LABEL);
    expect(formatRatioPercent(undefined)).toBe(MISSING_VALUE_LABEL);
    expect(formatRatioPercent(Number.NaN)).toBe(MISSING_VALUE_LABEL);
  });

  it("置信区间 / 样本量 / 计数 / 日期格式化", () => {
    expect(formatConfidenceInterval({ lower: 0.55, upper: 0.93 })).toBe(
      "95% 置信区间 [55.0%, 93.0%]",
    );
    expect(formatConfidenceInterval({ lower: 0, upper: 1, confidenceLevel: 0.9 })).toBe(
      "90% 置信区间 [0.0%, 100.0%]",
    );
    expect(formatConfidenceInterval(null)).toBe(MISSING_VALUE_LABEL);
    expect(formatConfidenceInterval(undefined)).toBe(MISSING_VALUE_LABEL);

    expect(formatSampleSize(10)).toBe("10 题");
    expect(formatSampleSize(0)).toBe("0 题");
    expect(formatSampleSize(null)).toBe(MISSING_VALUE_LABEL);
    expect(formatCount(0)).toBe("0");
    expect(formatCount(7)).toBe("7");
    expect(formatCount(null)).toBe(MISSING_VALUE_LABEL);

    expect(formatDateTime("2027-01-01T09:05:00.000Z")).toMatch(/2027/);
    expect(formatDateTime(null)).toBe(MISSING_VALUE_LABEL);
    expect(formatDateTime("not-a-date")).toBe(MISSING_VALUE_LABEL);
    expect(NO_DATA_LABEL).toBe("暂无数据");
  });
});

describe("gating 门控规则（§3.6）", () => {
  it("云端门控：同步关闭 / 未知 / 离线 / 未登录 依次禁用并给统一文案与下一步", () => {
    expect(
      evaluateCloudGate({
        ...ALLOWED_INPUT,
        sync: { switch: "unknown", availability: "not_connected" },
      }),
    ).toMatchObject({
      allowed: false,
      reason: "SYNC_UNKNOWN",
      message: "同步状态未知（未接入）",
      nextAction: { href: "/settings" },
    });
    expect(
      evaluateCloudGate({
        ...ALLOWED_INPUT,
        sync: { switch: "unknown", availability: "read_failed" },
      }),
    ).toMatchObject({ reason: "SYNC_UNKNOWN" });
    expect(
      evaluateCloudGate({
        ...ALLOWED_INPUT,
        sync: { switch: "off", availability: "available" },
      }),
    ).toMatchObject({
      reason: "SYNC_OFF",
      message: "同步已关闭：需开启同步并联网",
      nextAction: { href: "/settings" },
    });
    expect(evaluateCloudGate({ ...ALLOWED_INPUT, online: false })).toMatchObject({
      reason: "OFFLINE",
      message: "当前离线：需开启同步并联网",
    });
    for (const status of ["anonymous", "unavailable"] as const) {
      expect(evaluateCloudGate({ ...ALLOWED_INPUT, session: { status } })).toMatchObject({
        reason: "NOT_LOGGED_IN",
        message: "请先登录后使用",
        nextAction: { href: "/login" },
      });
    }
    expect(evaluateCloudGate(ALLOWED_INPUT)).toEqual({ allowed: true });
  });

  it("问答门控：云端门控通过后仍需已同步 + 索引就绪；状态缺失不猜测为就绪", () => {
    expect(evaluateQaGate(ALLOWED_INPUT, { syncState: "synced", indexStatus: "ready" })).toEqual({
      allowed: true,
    });
    expect(
      evaluateQaGate(ALLOWED_INPUT, { syncState: "not_synced", indexStatus: "ready" }),
    ).toMatchObject({ allowed: false, reason: "HANDOUT_NOT_SYNCED" });
    expect(evaluateQaGate(ALLOWED_INPUT, null)).toMatchObject({
      allowed: false,
      reason: "HANDOUT_NOT_SYNCED",
    });
    expect(
      evaluateQaGate(ALLOWED_INPUT, { syncState: "synced", indexStatus: "pendingIndex" }),
    ).toMatchObject({ allowed: false, reason: "INDEX_NOT_READY" });
    expect(
      evaluateQaGate(ALLOWED_INPUT, { syncState: "synced", indexStatus: "absent" }),
    ).toMatchObject({ allowed: false, reason: "INDEX_NOT_READY" });
    for (const syncState of ["syncing", "stale"] as const) {
      expect(evaluateQaGate(ALLOWED_INPUT, { syncState, indexStatus: "ready" })).toMatchObject({
        allowed: false,
        reason: "HANDOUT_NOT_SYNCED",
      });
    }
    // 云端门控失败优先返回，不进入版本状态判断
    expect(
      evaluateQaGate(
        { ...ALLOWED_INPUT, session: { status: "anonymous" } },
        { syncState: "synced", indexStatus: "ready" },
      ),
    ).toMatchObject({ reason: "NOT_LOGGED_IN" });
  });

  it("知识库云端状态读取门控", () => {
    expect(canReadCloudKnowledgeBaseStatus(ALLOWED_INPUT)).toBe(true);
    expect(canReadCloudKnowledgeBaseStatus({ ...ALLOWED_INPUT, online: false })).toBe(false);
    expect(
      canReadCloudKnowledgeBaseStatus({
        ...ALLOWED_INPUT,
        sync: { switch: "off", availability: "available" },
      }),
    ).toBe(false);
    expect(
      canReadCloudKnowledgeBaseStatus({ ...ALLOWED_INPUT, session: { status: "unavailable" } }),
    ).toBe(false);
  });
});

describe("app-error-display 错误展示归一", () => {
  it("契约内 AppError 保真展示", () => {
    expect(
      toDisplayAppError({
        code: "UNAUTHENTICATED",
        message: "未认证或登录状态无效",
        guidance: "前往登录页完成登录后重试",
        retryable: false,
        requestId: "b5555555-5555-4555-8555-555555555502",
      }),
    ).toEqual({
      code: "UNAUTHENTICATED",
      message: "未认证或登录状态无效",
      guidance: "前往登录页完成登录后重试",
      retryable: false,
      requestId: "b5555555-5555-4555-8555-555555555502",
      normalizedUnknown: false,
    });
  });

  it("未知 / 缺失错误码归 UNKNOWN_ERROR，原始标识不出现在展示对象中", () => {
    const unknownCode = toDisplayAppError({
      code: "SOME_UNREGISTERED_CODE",
      message: "raw upstream message",
      retryable: false,
    });
    expect(unknownCode.code).toBe("UNKNOWN_ERROR");
    expect(unknownCode.normalizedUnknown).toBe(true);
    expect(JSON.stringify(unknownCode)).not.toContain("SOME_UNREGISTERED_CODE");
    expect(JSON.stringify(unknownCode)).not.toContain("raw upstream message");

    expect(toDisplayAppError(new Error("secret stack")).code).toBe("UNKNOWN_ERROR");
    expect(toDisplayAppError(null).code).toBe("UNKNOWN_ERROR");
    expect(JSON.stringify(toDisplayAppError(new Error("secret stack")))).not.toContain("secret");
  });
});

describe("chart-palette 统一色板", () => {
  it("8 色、互不相同、循环取色", () => {
    expect(CHART_PALETTE).toHaveLength(8);
    expect(new Set(CHART_PALETTE).size).toBe(8);
    expect(chartColorAt(0)).toBe(CHART_PALETTE[0]);
    expect(chartColorAt(8)).toBe(CHART_PALETTE[0]);
    expect(chartColorAt(-1)).toBe(CHART_PALETTE[7]);
    for (const color of CHART_PALETTE) {
      expect(color).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});
