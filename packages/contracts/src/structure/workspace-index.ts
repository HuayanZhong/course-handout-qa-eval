import { z } from "zod";

import { isoTimestampSchema, schemaVersionSchema } from "./primitives.ts";

export const courseRecordSchema = z
  .object({
    courseId: z.string().min(1),
    title: z.string().min(1),
    createdAt: isoTimestampSchema,
  })
  .strict();
export type CourseRecord = z.infer<typeof courseRecordSchema>;

export const handoutRecordSchema = z
  .object({
    handoutId: z.string().min(1),
    courseId: z.string().min(1),
    title: z.string().min(1),
    createdAt: isoTimestampSchema,
  })
  .strict();
export type HandoutRecord = z.infer<typeof handoutRecordSchema>;

/**
 * 本地工作区登记索引（v2.1 方案 A：仅 `courses` / `handouts` 登记）。
 *
 * 版本状态 / `structureVersion` / `contentHash` / `totalPages` 等一律以
 * `handouts/<handoutVersionId>/meta.json` 为唯一事实来源，不写入本索引。
 */
export const workspaceIndexSchema = z
  .object({
    schemaVersion: schemaVersionSchema,
    courses: z.array(courseRecordSchema),
    handouts: z.array(handoutRecordSchema),
  })
  .strict()
  .superRefine((index, ctx) => {
    const courseIds = new Set<string>();
    index.courses.forEach((course, courseIndex) => {
      if (courseIds.has(course.courseId)) {
        ctx.addIssue({
          code: "custom",
          path: ["courses", courseIndex, "courseId"],
          message: `duplicate courseId: ${course.courseId}`,
        });
      }
      courseIds.add(course.courseId);
    });
    const handoutIds = new Set<string>();
    index.handouts.forEach((handout, handoutIndex) => {
      if (handoutIds.has(handout.handoutId)) {
        ctx.addIssue({
          code: "custom",
          path: ["handouts", handoutIndex, "handoutId"],
          message: `duplicate handoutId: ${handout.handoutId}`,
        });
      }
      handoutIds.add(handout.handoutId);
      if (!courseIds.has(handout.courseId)) {
        ctx.addIssue({
          code: "custom",
          path: ["handouts", handoutIndex, "courseId"],
          message: `handout references unknown course: ${handout.courseId}`,
        });
      }
    });
  });
export type WorkspaceIndex = z.infer<typeof workspaceIndexSchema>;

/** 本地校正人标识（非密钥，仅本地；首次启动由主进程生成 UUID 并原子落盘）。 */
export const localIdentitySchema = z
  .object({
    schemaVersion: schemaVersionSchema,
    localUserId: z.string().min(1),
    createdAt: isoTimestampSchema,
  })
  .strict();
export type LocalIdentity = z.infer<typeof localIdentitySchema>;
