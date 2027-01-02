import { afterEach, describe, expect, it, vi } from "vitest";

import { isRendererFixtureMode } from "../../src/adapters/fixture-gate";
import { isServerFixtureMode } from "../../src/server/fixtures/gate";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("fixture 双条件硬门禁：渲染端（NEXT_PUBLIC_HANDOUT_FIXTURE_MODE）", () => {
  it("仅当 fixtureFlag === '1' 且 NODE_ENV !== 'production' 时生效", () => {
    expect(isRendererFixtureMode("1", "development")).toBe(true);
    expect(isRendererFixtureMode("1", "test")).toBe(true);
    expect(isRendererFixtureMode("1", undefined)).toBe(true);
  });

  it("生产构建即使误设标志也不生效（NODE_ENV=production）", () => {
    expect(isRendererFixtureMode("1", "production")).toBe(false);
  });

  it("未设置标志 / 其他值不生效", () => {
    expect(isRendererFixtureMode(undefined, "development")).toBe(false);
    expect(isRendererFixtureMode("", "test")).toBe(false);
    expect(isRendererFixtureMode("0", "test")).toBe(false);
    expect(isRendererFixtureMode("true", "test")).toBe(false);
    expect(isRendererFixtureMode("2", "development")).toBe(false);
  });

  it("默认参数读取 process.env（不靠调用方显式传参）", () => {
    vi.stubEnv("NEXT_PUBLIC_HANDOUT_FIXTURE_MODE", "1");
    vi.stubEnv("NODE_ENV", "development");
    expect(isRendererFixtureMode()).toBe(true);
    vi.stubEnv("NODE_ENV", "production");
    expect(isRendererFixtureMode()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_HANDOUT_FIXTURE_MODE", "");
    vi.stubEnv("NODE_ENV", "development");
    expect(isRendererFixtureMode()).toBe(false);
  });
});

describe("fixture 双条件硬门禁：BFF（HANDOUT_FIXTURE_MODE）", () => {
  it("仅当 fixtureFlag === '1' 且 NODE_ENV !== 'production' 时生效", () => {
    expect(isServerFixtureMode("1", "development")).toBe(true);
    expect(isServerFixtureMode("1", "test")).toBe(true);
    expect(isServerFixtureMode("1", undefined)).toBe(true);
  });

  it("生产运行时即使误设标志也不返回夹具数据（NODE_ENV=production）", () => {
    expect(isServerFixtureMode("1", "production")).toBe(false);
  });

  it("未设置标志 / 其他值不生效", () => {
    expect(isServerFixtureMode(undefined, "development")).toBe(false);
    expect(isServerFixtureMode("", "test")).toBe(false);
    expect(isServerFixtureMode("true", "development")).toBe(false);
  });

  it("默认参数读取 process.env", () => {
    vi.stubEnv("HANDOUT_FIXTURE_MODE", "1");
    vi.stubEnv("NODE_ENV", "test");
    expect(isServerFixtureMode()).toBe(true);
    vi.stubEnv("NODE_ENV", "production");
    expect(isServerFixtureMode()).toBe(false);
    vi.stubEnv("HANDOUT_FIXTURE_MODE", "");
    vi.stubEnv("NODE_ENV", "test");
    expect(isServerFixtureMode()).toBe(false);
  });
});
