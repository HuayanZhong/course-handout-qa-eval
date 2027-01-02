/**
 * 实验单变量约束校验 `validateExperimentVariants`（FOMA-36 v3.1 §2.3 / AC-19，纯确定性、零 I/O）。
 *
 * 规则（单变量实验）：
 * - 每个变体与基线快照的差异（仅比 `config` 四组，复用 `diffConfigSnapshots`）**至少一处**；
 * - 差异字段**全部**落在声明变量允许字段内：
 *   - `split` → `split.*`（`split` 分组全部字段：结构感知预算 / 固定长度档位 / 算法版本等）；
 *   - `retrieval.rerankEnabled` → `retrieval.rerankEnabled`、`retrieval.rerankModelVersion`、
 *     `retrieval.rerankTopN`；
 *   - `qa.promptVersion` → `qa.promptVersion`；
 * - 越界字段返回越界字段路径清单（按 `path` 码点序）；与基线完全一致返回无差异违规；
 * - 跨 workspace / 不存在快照 / 评测集未发布等归属校验由服务层（S-T6.1）在调用本函数前完成。
 */

import { EXPERIMENT_VARIABLES, type ExperimentVariable } from "@handout/contracts";

import { compareCodePoints } from "../text/code-point.ts";
import { diffConfigSnapshots, type ConfigSnapshotDiffInput } from "./diff.ts";

export { EXPERIMENT_VARIABLES };
export type { ExperimentVariable };

/** 各变量允许字段路径：`split.*` 为前缀规则（分组全部字段），其余为精确路径。 */
export const EXPERIMENT_VARIABLE_ALLOWED_FIELD_PATHS: Readonly<
  Record<ExperimentVariable, readonly string[]>
> = {
  split: ["split.*"],
  "retrieval.rerankEnabled": [
    "retrieval.rerankEnabled",
    "retrieval.rerankModelVersion",
    "retrieval.rerankTopN",
  ],
  "qa.promptVersion": ["qa.promptVersion"],
};

/** 判断某个 `config` 叶子路径是否在声明变量允许字段内（由允许字段表派生，单一来源）。 */
export function isAllowedExperimentVariablePath(
  variable: ExperimentVariable,
  fieldPath: string,
): boolean {
  const allowed = EXPERIMENT_VARIABLE_ALLOWED_FIELD_PATHS[variable];
  return allowed.some((pattern) =>
    pattern.endsWith(".*") ? fieldPath.startsWith(pattern.slice(0, -1)) : fieldPath === pattern,
  );
}

export const EXPERIMENT_VARIANT_VIOLATION_REASONS = [
  "NO_VARIANTS",
  "NO_DIFFERENCE",
  "OUT_OF_SCOPE_FIELD",
] as const;

export type ExperimentVariantViolationReason =
  (typeof EXPERIMENT_VARIANT_VIOLATION_REASONS)[number];

export interface ExperimentVariantViolation {
  /** 1 起始变体序号；`NO_VARIANTS` 时为 0。 */
  variantOrdinal: number;
  snapshotId: string;
  reasonCode: ExperimentVariantViolationReason;
  /** 越界字段路径清单（`OUT_OF_SCOPE_FIELD`）或空数组。 */
  fieldPaths: string[];
}

export interface ExperimentVariantSnapshotInput {
  snapshotId: string;
  label?: string | null;
  /** 快照内容（只读取 `config` 四组；`promptBindings` 不参与 diff）。 */
  content: ConfigSnapshotDiffInput;
}

export interface ValidateExperimentVariantsInput {
  variable: ExperimentVariable;
  baseline: ExperimentVariantSnapshotInput;
  variants: readonly ExperimentVariantSnapshotInput[];
}

export interface ValidateExperimentVariantsResult {
  ok: boolean;
  violations: ExperimentVariantViolation[];
}

/**
 * 校验实验变体是否满足单变量约束。返回全部违规（按变体顺序）；`ok = violations.length === 0`。
 */
export function validateExperimentVariants(
  input: ValidateExperimentVariantsInput,
): ValidateExperimentVariantsResult {
  const violations: ExperimentVariantViolation[] = [];
  if (input.variants.length === 0) {
    violations.push({
      variantOrdinal: 0,
      snapshotId: "",
      reasonCode: "NO_VARIANTS",
      fieldPaths: [],
    });
    return { ok: false, violations };
  }

  input.variants.forEach((variant, index) => {
    const ordinal = index + 1;
    const diff = diffConfigSnapshots(input.baseline.content, variant.content);
    if (diff.length === 0) {
      violations.push({
        variantOrdinal: ordinal,
        snapshotId: variant.snapshotId,
        reasonCode: "NO_DIFFERENCE",
        fieldPaths: [],
      });
      return;
    }
    const outOfScope = diff
      .map((entry) => entry.path)
      .filter((path) => !isAllowedExperimentVariablePath(input.variable, path))
      .toSorted(compareCodePoints);
    if (outOfScope.length > 0) {
      violations.push({
        variantOrdinal: ordinal,
        snapshotId: variant.snapshotId,
        reasonCode: "OUT_OF_SCOPE_FIELD",
        fieldPaths: outOfScope,
      });
    }
  });

  return { ok: violations.length === 0, violations };
}
