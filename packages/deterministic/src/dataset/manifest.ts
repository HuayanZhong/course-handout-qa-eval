/**
 * 评测集版本 manifest 构建（FOMA-36 v3.1 §2.1 / F-08 / AC-10，纯确定性、零 I/O）。
 *
 * manifest 契约见 `@handout/contracts` `dataset/manifest.ts`（`datasetManifestSchema`）：
 * `datasetVersion`、`schemaVersion`、`itemCount`、`questionTypeCounts`（六类全量计数，零值保留）、
 * `courseCounts`（数组，按 `courseId` 码点序；每项含 `courseId` / `courseName` / `itemCount` /
 * `questionTypeCounts`）、`contentHash`、`sourceFileSha256`（无导入原件为 `null`）、`publishedAt`
 * （服务端在发布事务内传入，本函数不读时钟）。
 *
 * 发布在 draft 态先物化最终标签（`finalLabels`）并校验，再计算 manifest / `contentHash`，最后置
 * `published`；发布后 manifest 不可变。
 */

import {
  DATASET_SCHEMA_VERSION,
  QUESTION_TYPES,
  type DatasetCourseCount,
  type DatasetManifest,
  type DatasetSchemaVersion,
  type QuestionType,
  type QuestionTypeCounts,
} from "@handout/contracts";

import { compareCodePoints } from "../text/code-point.ts";

const QUESTION_TYPE_SET: ReadonlySet<string> = new Set(QUESTION_TYPES);

export interface DatasetManifestItemInput {
  itemId: string;
  questionType: string;
  courseId: string;
  courseName: string;
}

export interface BuildDatasetManifestInput {
  datasetVersion: string;
  schemaVersion?: DatasetSchemaVersion;
  items: readonly DatasetManifestItemInput[];
  contentHash: string;
  sourceFileSha256?: string | null;
  publishedAt: string;
}

function emptyQuestionTypeCounts(): QuestionTypeCounts {
  const counts = {} as Record<QuestionType, number>;
  for (const type of QUESTION_TYPES) {
    counts[type] = 0;
  }
  return counts;
}

/**
 * 构建不可变 manifest（相同输入逐字节一致）。
 * 未知 `questionType` / 同 `courseId` 的 `courseName` 不一致抛 `RangeError`
 * （调用方应已通过契约 schema 校验，不应出现）。
 */
export function buildDatasetManifest(input: BuildDatasetManifestInput): DatasetManifest {
  const courseMap = new Map<string, { courseName: string; counts: QuestionTypeCounts }>();

  for (const item of input.items) {
    if (!QUESTION_TYPE_SET.has(item.questionType)) {
      throw new RangeError(`buildDatasetManifest: unknown questionType "${item.questionType}"`);
    }
    const type = item.questionType as QuestionType;
    const existing = courseMap.get(item.courseId);
    if (existing === undefined) {
      const counts = emptyQuestionTypeCounts();
      counts[type] = 1;
      courseMap.set(item.courseId, { courseName: item.courseName, counts });
    } else {
      if (existing.courseName !== item.courseName) {
        throw new RangeError(
          `buildDatasetManifest: inconsistent courseName for courseId "${item.courseId}"`,
        );
      }
      existing.counts[type] += 1;
    }
  }

  const courseCounts: DatasetCourseCount[] = [...courseMap.entries()]
    .toSorted(([a], [b]) => compareCodePoints(a, b))
    .map(([courseId, { courseName, counts }]) => ({
      courseId,
      courseName,
      itemCount: QUESTION_TYPES.reduce((sum, type) => sum + counts[type], 0),
      questionTypeCounts: counts,
    }));
  const questionTypeCounts = emptyQuestionTypeCounts();
  for (const course of courseCounts) {
    for (const type of QUESTION_TYPES) {
      questionTypeCounts[type] += course.questionTypeCounts[type];
    }
  }

  return {
    datasetVersion: input.datasetVersion,
    schemaVersion: input.schemaVersion ?? DATASET_SCHEMA_VERSION,
    itemCount: input.items.length,
    courseCounts,
    questionTypeCounts,
    contentHash: input.contentHash,
    sourceFileSha256: input.sourceFileSha256 ?? null,
    publishedAt: input.publishedAt,
  };
}
