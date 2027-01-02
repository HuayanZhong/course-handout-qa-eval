import { z } from "zod";

import { handoutVersionSummarySchema } from "../structure/index.ts";
import { isoTimestampSchema } from "../structure/primitives.ts";

/**
 * 本计划（FOMA-33）新增的工作区受控 IPC 通道。
 * 模块 1 的 `handout:pickFile` / `handout:import` / `handout:discardCandidate` /
 * `handout:listVersions` / `parse:*` / `structure:*` 归 FOMA-30（`./structure.ts`），不在此重复。
 */
export const WORKSPACE_IPC_CHANNELS = {
  courseList: "course:list",
  courseCreate: "course:create",
  handoutList: "handout:list",
  handoutGetVersion: "handout:getVersion",
} as const;

export type WorkspaceIpcChannel =
  (typeof WORKSPACE_IPC_CHANNELS)[keyof typeof WORKSPACE_IPC_CHANNELS];

export const courseSummarySchema = z.object({
  courseId: z.string().min(1),
  name: z.string().min(1),
  createdAt: isoTimestampSchema.optional(),
});
export type CourseSummary = z.infer<typeof courseSummarySchema>;

export const handoutSummarySchema = z.object({
  handoutId: z.string().min(1),
  courseId: z.string().min(1),
  title: z.string().min(1),
});
export type HandoutSummary = z.infer<typeof handoutSummarySchema>;

/** `course:list`：无入参 → `{ courses }`。 */
export const courseListResultSchema = z.object({
  courses: z.array(courseSummarySchema),
});
export type CourseListResult = z.infer<typeof courseListResultSchema>;

/** `course:create`：空名 / 空白名被 schema 拒绝（按 `VALIDATION_ERROR` + `detail.field = "name"` 处理）；重名返回 `CONFLICT`。 */
export const courseCreateInputSchema = z
  .object({
    name: z.string().trim().min(1),
  })
  .strict();
export type CourseCreateInput = z.infer<typeof courseCreateInputSchema>;

export const courseCreateResultSchema = z.object({
  course: courseSummarySchema,
});
export type CourseCreateResult = z.infer<typeof courseCreateResultSchema>;

/** `handout:list`：按课程列讲义。 */
export const handoutListInputSchema = z
  .object({
    courseId: z.string().min(1),
  })
  .strict();
export type HandoutListInput = z.infer<typeof handoutListInputSchema>;

export const handoutListResultSchema = z.object({
  handouts: z.array(handoutSummarySchema),
});
export type HandoutListResult = z.infer<typeof handoutListResultSchema>;

/** `handout:getVersion`：缺失返回 `HANDOUT_VERSION_NOT_FOUND`。 */
export const handoutGetVersionInputSchema = z
  .object({
    handoutVersionId: z.string().min(1),
  })
  .strict();
export type HandoutGetVersionInput = z.infer<typeof handoutGetVersionInputSchema>;

/** `HandoutVersionSummary` = FOMA-30 schema + FOMA-33 唯一增量 `localSourceAvailable`。 */
export const handoutGetVersionResultSchema = handoutVersionSummarySchema;
export type HandoutGetVersionResult = z.infer<typeof handoutGetVersionResultSchema>;
