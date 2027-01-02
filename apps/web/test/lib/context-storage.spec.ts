// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  APP_CONTEXT_STORAGE_KEY,
  clearAppContextSelection,
  loadAppContextSelection,
  parseAppContextSelection,
  saveAppContextSelection,
} from "../../src/lib/context-storage";

beforeEach(() => {
  window.sessionStorage.clear();
});

afterEach(() => {
  window.sessionStorage.clear();
});

describe("顶栏上下文持久化（sessionStorage 仅 ID）", () => {
  it("保存 / 恢复 / 清理仅限三个 ID 字段", () => {
    saveAppContextSelection({
      selectedCourseId: "course-1",
      selectedHandoutId: "handout-1",
      selectedHandoutVersionId: "version-1",
    });
    expect(window.sessionStorage.length).toBe(1);
    expect(window.sessionStorage.getItem(APP_CONTEXT_STORAGE_KEY)).toBe(
      JSON.stringify({
        selectedCourseId: "course-1",
        selectedHandoutId: "handout-1",
        selectedHandoutVersionId: "version-1",
      }),
    );
    expect(loadAppContextSelection()).toEqual({
      selectedCourseId: "course-1",
      selectedHandoutId: "handout-1",
      selectedHandoutVersionId: "version-1",
    });

    clearAppContextSelection();
    expect(window.sessionStorage.length).toBe(0);
    expect(loadAppContextSelection()).toEqual({});
  });

  it("空选择不写入存储（移除键），避免无意义存储项", () => {
    saveAppContextSelection({});
    expect(window.sessionStorage.length).toBe(0);
    saveAppContextSelection({ selectedCourseId: "course-1" });
    expect(window.sessionStorage.length).toBe(1);
    saveAppContextSelection({});
    expect(window.sessionStorage.length).toBe(0);
  });

  it("非法 JSON / 未知键 / 非字符串值 / 空字符串均拒绝", () => {
    window.sessionStorage.setItem(APP_CONTEXT_STORAGE_KEY, "{not json");
    expect(loadAppContextSelection()).toEqual({});

    expect(parseAppContextSelection({ token: "secret" })).toBeNull();
    expect(parseAppContextSelection({ selectedCourseId: "" })).toBeNull();
    expect(parseAppContextSelection({ selectedCourseId: 123 })).toBeNull();
    expect(parseAppContextSelection(["course-1"])).toBeNull();
    expect(parseAppContextSelection(null)).toBeNull();
    expect(parseAppContextSelection({ selectedCourseId: "course-1", extra: "x" })).toBeNull();

    window.sessionStorage.setItem(
      APP_CONTEXT_STORAGE_KEY,
      JSON.stringify({ selectedCourseId: "course-1", token: "leak" }),
    );
    expect(loadAppContextSelection()).toEqual({});
  });

  it("非法选择不写入存储", () => {
    saveAppContextSelection({ selectedCourseId: "" });
    expect(window.sessionStorage.length).toBe(0);
  });
});
