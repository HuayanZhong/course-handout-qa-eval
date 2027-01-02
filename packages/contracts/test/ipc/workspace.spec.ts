import { describe, expect, it } from "vitest";

import {
  WORKSPACE_IPC_CHANNELS,
  courseCreateInputSchema,
  courseCreateResultSchema,
  courseListResultSchema,
  handoutGetVersionInputSchema,
  handoutGetVersionResultSchema,
  handoutListInputSchema,
  handoutListResultSchema,
  handoutSummarySchema,
} from "../../src/ipc/index";

const versionSummary = {
  schemaVersion: 1,
  handoutVersionId: "hv-1",
  courseId: "course-1",
  handoutId: "handout-1",
  title: "数据结构 第 1 章",
  format: "pdf",
  versionStatus: "succeeded",
  structureVersion: 1,
  totalPages: 12,
  pageIndexKind: "pdf_physical",
  createdAt: "2027-01-02T00:00:00.000Z",
  updatedAt: "2027-01-02T00:00:00.000Z",
  localSourceAvailable: true,
};

describe("workspace IPC channels", () => {
  it("uses namespaced channel names and does not define handout:create", () => {
    expect(WORKSPACE_IPC_CHANNELS).toEqual({
      courseList: "course:list",
      courseCreate: "course:create",
      handoutList: "handout:list",
      handoutGetVersion: "handout:getVersion",
    });
    expect(Object.values(WORKSPACE_IPC_CHANNELS)).not.toContain("handout:create");
  });

  it("validates course list / create results", () => {
    expect(
      courseListResultSchema.parse({
        courses: [
          { courseId: "course-1", name: "数据结构", createdAt: "2027-01-02T00:00:00.000Z" },
        ],
      }).courses,
    ).toHaveLength(1);
    expect(
      courseCreateResultSchema.parse({ course: { courseId: "c", name: "n" } }).course.name,
    ).toBe("n");
  });

  it("validates course:create input strictly", () => {
    expect(courseCreateInputSchema.parse({ name: "计算机网络" })).toEqual({ name: "计算机网络" });
    expect(courseCreateInputSchema.safeParse({ name: "" }).success).toBe(false);
    expect(courseCreateInputSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(courseCreateInputSchema.safeParse({ name: "x", extra: 1 }).success).toBe(false);
  });

  it("validates handout:list input / result and HandoutSummary", () => {
    expect(handoutListInputSchema.parse({ courseId: "course-1" })).toEqual({
      courseId: "course-1",
    });
    expect(handoutListInputSchema.safeParse({}).success).toBe(false);
    expect(handoutListInputSchema.safeParse({ courseId: "c", extra: 1 }).success).toBe(false);
    expect(
      handoutListResultSchema.parse({
        handouts: [{ handoutId: "handout-1", courseId: "course-1", title: "第 1 章" }],
      }).handouts[0]?.handoutId,
    ).toBe("handout-1");
    expect(handoutSummarySchema.safeParse({ handoutId: "h", courseId: "c" }).success).toBe(false);
  });

  it("handout:getVersion returns HandoutVersionSummary with localSourceAvailable increment", () => {
    expect(
      handoutGetVersionInputSchema.safeParse({ handoutVersionId: "hv-1", extra: 1 }).success,
    ).toBe(false);
    expect(handoutGetVersionResultSchema.parse(versionSummary)).toEqual(versionSummary);
    const { localSourceAvailable: _omitted, ...withoutLocalSource } = versionSummary;
    expect(handoutGetVersionResultSchema.safeParse(withoutLocalSource).success).toBe(false);
    expect(
      handoutGetVersionResultSchema.safeParse({ ...versionSummary, versionStatus: "ready" })
        .success,
    ).toBe(false);
    // 解析成功态必须带 structureVersion / totalPages / pageIndexKind
    expect(
      handoutGetVersionResultSchema.safeParse({
        ...versionSummary,
        structureVersion: null,
      }).success,
    ).toBe(false);
  });

  it("accepts docx logical page kind without implying physical Word page", () => {
    const docx = {
      ...versionSummary,
      format: "docx",
      pageIndexKind: "docx_logical_page",
      localSourceAvailable: false,
    };
    expect(handoutGetVersionResultSchema.parse(docx).pageIndexKind).toBe("docx_logical_page");
  });
});
