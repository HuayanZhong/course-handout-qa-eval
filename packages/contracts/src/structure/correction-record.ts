import { z } from "zod";

import { isoTimestampSchema, schemaVersionSchema } from "./primitives.ts";

export const correctedBySchema = z
  .object({
    kind: z.enum(["local", "auth"]),
    id: z.string().min(1),
  })
  .strict();
export type CorrectedBy = z.infer<typeof correctedBySchema>;

export const CORRECTION_TYPES = [
  "change_level",
  "merge_nodes",
  "delete_header_footer",
  "revert_to_version",
] as const;

export const correctionTypeSchema = z.enum(CORRECTION_TYPES);
export type CorrectionType = z.infer<typeof correctionTypeSchema>;

export const changeLevelActionSchema = z.enum(["promote", "demote", "reparent"]);
export type ChangeLevelAction = z.infer<typeof changeLevelActionSchema>;

export const changeLevelParamsSchema = z
  .object({
    nodeId: z.string().min(1),
    action: changeLevelActionSchema,
    /** `action = 'reparent'` 时必填。 */
    newParentId: z.string().min(1).optional(),
    /** 仅 `reparent` 生效；缺省追加到末尾。 */
    insertIndex: z.number().int().min(0).optional(),
    /** 操作前父节点（由主进程写入审计，不接受渲染端入参）。 */
    previousParentId: z.string().min(1).optional(),
  })
  .strict()
  .superRefine((params, ctx) => {
    if (params.action === "reparent" && params.newParentId === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["newParentId"],
        message: "newParentId is required when action is reparent",
      });
    }
  });
export type ChangeLevelParams = z.infer<typeof changeLevelParamsSchema>;

export const mergeNodesParamsSchema = z
  .object({
    nodeIds: z.array(z.string().min(1)).min(2),
  })
  .strict()
  .superRefine((params, ctx) => {
    if (new Set(params.nodeIds).size !== params.nodeIds.length) {
      ctx.addIssue({
        code: "custom",
        path: ["nodeIds"],
        message: "nodeIds must not contain duplicates",
      });
    }
  });
export type MergeNodesParams = z.infer<typeof mergeNodesParamsSchema>;

export const deleteHeaderFooterParamsSchema = z
  .object({
    mode: z.enum(["selected", "repeated_text"]),
    /** 实际删除的段落节点 ID（按删除前 DFS 顺序）。 */
    nodeIds: z.array(z.string().min(1)).min(1),
    ruleVersion: z.string().min(1),
  })
  .strict()
  .superRefine((params, ctx) => {
    if (new Set(params.nodeIds).size !== params.nodeIds.length) {
      ctx.addIssue({
        code: "custom",
        path: ["nodeIds"],
        message: "nodeIds must not contain duplicates",
      });
    }
  });
export type DeleteHeaderFooterParams = z.infer<typeof deleteHeaderFooterParamsSchema>;

export const revertToVersionParamsSchema = z
  .object({
    targetStructureVersion: z.number().int().min(1),
  })
  .strict();
export type RevertToVersionParams = z.infer<typeof revertToVersionParamsSchema>;

export const correctionParamsSchema = z.union([
  changeLevelParamsSchema,
  mergeNodesParamsSchema,
  deleteHeaderFooterParamsSchema,
  revertToVersionParamsSchema,
]);
export type CorrectionParams = z.infer<typeof correctionParamsSchema>;

function paramsMatchCorrectionType(
  correctionType: CorrectionType,
  params: CorrectionParams,
): boolean {
  switch (correctionType) {
    case "change_level":
      return "nodeId" in params && "action" in params;
    case "merge_nodes":
      return "nodeIds" in params && !("mode" in params) && !("nodeId" in params);
    case "delete_header_footer":
      return "mode" in params && "nodeIds" in params && "ruleVersion" in params;
    case "revert_to_version":
      return "targetStructureVersion" in params;
    default:
      return false;
  }
}

function sameStringArray(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

/**
 * 人工校正记录（只追加、不修改）。
 *
 * v2.1 补丁 3 钉死字段口径：
 * - `merge_nodes`：`predecessorNodeIds` 等于 `params.nodeIds`（≥2），`affectedNodeIds` 为新合并节点（1 项）；
 * - `change_level`：`predecessorNodeIds` 为 `[]`，`affectedNodeIds` 为被移动节点及其全部后代（含 `params.nodeId`）；
 * - `delete_header_footer`：`predecessorNodeIds` 为 `[]`，`affectedNodeIds` 与 `params.nodeIds` 同集合同顺序；
 * - `revert_to_version`：`predecessorNodeIds` 为 `[]`，`targetStructureVersion < beforeStructureVersion`。
 */
export const correctionRecordSchema = z
  .object({
    schemaVersion: schemaVersionSchema,
    /** `c-<handoutVersionId>-v<afterStructureVersion>`（主进程按版本生成，版本内唯一）。 */
    correctionId: z.string().min(1),
    handoutVersionId: z.string().min(1),
    correctionType: correctionTypeSchema,
    correctedBy: correctedBySchema,
    correctedAt: isoTimestampSchema,
    params: correctionParamsSchema,
    affectedNodeIds: z.array(z.string().min(1)),
    predecessorNodeIds: z.array(z.string().min(1)),
    beforeStructureVersion: z.number().int().min(1),
    afterStructureVersion: z.number().int().min(2),
  })
  .superRefine((record, ctx) => {
    if (record.afterStructureVersion !== record.beforeStructureVersion + 1) {
      ctx.addIssue({
        code: "custom",
        path: ["afterStructureVersion"],
        message: "afterStructureVersion must equal beforeStructureVersion + 1",
      });
    }
    if (!paramsMatchCorrectionType(record.correctionType, record.params)) {
      ctx.addIssue({
        code: "custom",
        path: ["params"],
        message: "params shape must match correctionType",
      });
      return;
    }
    if (
      record.correctionId !==
      `c-${record.handoutVersionId}-v${String(record.afterStructureVersion)}`
    ) {
      // correctionId 规则为推荐格式（版本内唯一）；不匹配时仅提示性拒绝，避免与按版本推导的读取逻辑失配。
      ctx.addIssue({
        code: "custom",
        path: ["correctionId"],
        message: "correctionId must match c-<handoutVersionId>-v<afterStructureVersion>",
      });
    }

    const params = record.params;
    switch (record.correctionType) {
      case "change_level": {
        if (!("nodeId" in params)) {
          return;
        }
        if (record.predecessorNodeIds.length !== 0) {
          ctx.addIssue({
            code: "custom",
            path: ["predecessorNodeIds"],
            message: "change_level predecessorNodeIds must be empty",
          });
        }
        if (!record.affectedNodeIds.includes(params.nodeId)) {
          ctx.addIssue({
            code: "custom",
            path: ["affectedNodeIds"],
            message: "change_level affectedNodeIds must include params.nodeId",
          });
        }
        return;
      }
      case "merge_nodes": {
        if (!("nodeIds" in params) || "mode" in params) {
          return;
        }
        if (!sameStringArray(record.predecessorNodeIds, params.nodeIds)) {
          ctx.addIssue({
            code: "custom",
            path: ["predecessorNodeIds"],
            message: "merge_nodes predecessorNodeIds must equal params.nodeIds",
          });
        }
        if (record.affectedNodeIds.length !== 1) {
          ctx.addIssue({
            code: "custom",
            path: ["affectedNodeIds"],
            message: "merge_nodes affectedNodeIds must contain exactly the merged node id",
          });
        } else if (params.nodeIds.includes(record.affectedNodeIds[0] ?? "")) {
          ctx.addIssue({
            code: "custom",
            path: ["affectedNodeIds"],
            message: "merge_nodes affectedNodeIds must be the new merged node id",
          });
        }
        return;
      }
      case "delete_header_footer": {
        if (!("mode" in params) || !("nodeIds" in params)) {
          return;
        }
        if (record.predecessorNodeIds.length !== 0) {
          ctx.addIssue({
            code: "custom",
            path: ["predecessorNodeIds"],
            message: "delete_header_footer predecessorNodeIds must be empty",
          });
        }
        if (!sameStringArray(record.affectedNodeIds, params.nodeIds)) {
          ctx.addIssue({
            code: "custom",
            path: ["affectedNodeIds"],
            message: "delete_header_footer affectedNodeIds must equal params.nodeIds",
          });
        }
        return;
      }
      case "revert_to_version": {
        if (!("targetStructureVersion" in params)) {
          return;
        }
        if (record.predecessorNodeIds.length !== 0) {
          ctx.addIssue({
            code: "custom",
            path: ["predecessorNodeIds"],
            message: "revert_to_version predecessorNodeIds must be empty",
          });
        }
        if (params.targetStructureVersion >= record.beforeStructureVersion) {
          ctx.addIssue({
            code: "custom",
            path: ["params", "targetStructureVersion"],
            message: "targetStructureVersion must be less than beforeStructureVersion",
          });
        }
        if (params.targetStructureVersion < 1 || !Number.isInteger(params.targetStructureVersion)) {
          ctx.addIssue({
            code: "custom",
            path: ["params", "targetStructureVersion"],
            message: "targetStructureVersion must be a positive integer",
          });
        }
        return;
      }
      default: {
        return;
      }
    }
  });
export type CorrectionRecord = z.infer<typeof correctionRecordSchema>;
