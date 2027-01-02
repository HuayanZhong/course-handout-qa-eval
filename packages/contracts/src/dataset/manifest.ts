import { z } from "zod";

import { isoTimestampSchema, sha256HexSchema } from "../structure/primitives.ts";
import { questionTypeSchema } from "../api/enums.ts";
import { QUESTION_TYPES } from "./item.ts";

/**
 * 评测集版本 manifest（FOMA-36 / REQ-M6-001 F-08；计划 v2.1 §3.3 / §3.4）。
 *
 * 发布成功时写入不可变 manifest：版本标识、schema 版本、题项总数、按课程与六类问题类型计数、
 * 内容哈希、导入原件 sha256（如有）与 `publishedAt`。`publishedAt` 在内容哈希 preimage 之外。
 */

export const DATASET_SCHEMA_VERSION = "dataset-schema/v1" as const;
export const datasetSchemaVersionSchema = z.literal(DATASET_SCHEMA_VERSION);
export type DatasetSchemaVersion = z.infer<typeof datasetSchemaVersionSchema>;

/** 六类问题类型计数（键集合穷尽 `QUESTION_TYPES`，缺键 / 多余键均拒绝）。 */
export const questionTypeCountsSchema = z.record(questionTypeSchema, z.number().int().min(0));
export type QuestionTypeCounts = z.infer<typeof questionTypeCountsSchema>;

export const datasetCourseCountSchema = z
  .object({
    courseId: z.string().min(1),
    courseName: z.string().min(1),
    itemCount: z.number().int().min(0),
    questionTypeCounts: questionTypeCountsSchema,
  })
  .strict()
  .superRefine((course, ctx) => {
    const sum = QUESTION_TYPES.reduce((total, type) => total + course.questionTypeCounts[type], 0);
    if (sum !== course.itemCount) {
      ctx.addIssue({
        code: "custom",
        path: ["itemCount"],
        message: "course.itemCount 必须等于该课程六类问题类型计数之和",
      });
    }
  });
export type DatasetCourseCount = z.infer<typeof datasetCourseCountSchema>;

export const datasetManifestSchema = z
  .object({
    datasetVersion: z.string().trim().min(1),
    schemaVersion: datasetSchemaVersionSchema,
    itemCount: z.number().int().min(0),
    courseCounts: z.array(datasetCourseCountSchema),
    questionTypeCounts: questionTypeCountsSchema,
    contentHash: sha256HexSchema,
    // 导入原件 SHA-256（REQ F-08「导入原件 sha256（如有）」）；无导入原件时为 null
    sourceFileSha256: sha256HexSchema.nullable(),
    publishedAt: isoTimestampSchema,
  })
  .strict()
  .superRefine((manifest, ctx) => {
    const questionTypeSum = QUESTION_TYPES.reduce(
      (total, type) => total + manifest.questionTypeCounts[type],
      0,
    );
    if (questionTypeSum !== manifest.itemCount) {
      ctx.addIssue({
        code: "custom",
        path: ["itemCount"],
        message: "itemCount 必须等于六类问题类型计数之和",
      });
    }
    const seenCourseIds = new Set<string>();
    let courseSum = 0;
    manifest.courseCounts.forEach((course, index) => {
      courseSum += course.itemCount;
      if (seenCourseIds.has(course.courseId)) {
        ctx.addIssue({
          code: "custom",
          path: ["courseCounts", index, "courseId"],
          message: "courseCounts.courseId 不得重复",
        });
      }
      seenCourseIds.add(course.courseId);
    });
    if (courseSum !== manifest.itemCount) {
      ctx.addIssue({
        code: "custom",
        path: ["courseCounts"],
        message: "courseCounts 计数之和必须等于 itemCount",
      });
    }
  });
export type DatasetManifest = z.infer<typeof datasetManifestSchema>;
