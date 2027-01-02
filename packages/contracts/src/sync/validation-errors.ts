import type { ZodError } from "zod";

import { SYNC_REASON_CODES, type SyncReasonCode } from "./reason-codes.ts";

/**
 * 同步报文 Zod 校验错误 → 契约错误映射（FOMA-37 架构师裁决 B-4）。
 *
 * - **任意深度**的 `unrecognized_keys`（含内层 `.strict()` 如 `chunkSchema` / `structureNodeSchema`）
 *   与禁止字段 denylist 命中统一映射为 `VALIDATION_ERROR` + `reasonCode=FORBIDDEN_FIELD`
 *   + `field`（仅出错键路径，不含值，不透出 Zod 原始 `message`）；
 * - 原始入参审计的超限 / 禁止字段 / 不支持对象类型自定义 issue 按 reasonCode 归类；
 * - 其余校验失败映射为 `VALIDATION_ERROR` + 首个出错字段路径（无路径时 `field: null`）。
 * 纯函数，供 T1 契约单测与 T7 `SyncModule` 统一复用。
 */
export type SyncValidationReasonCode = SyncReasonCode | "VALIDATION_ERROR";

export interface MappedSyncValidationIssue {
  reasonCode: SyncValidationReasonCode;
  /** 出错字段路径（`a.b.0.c`，不含值）；无字段路径时为 `null`。 */
  field: string | null;
}

interface ZodIssueLike {
  code?: string;
  path?: readonly PropertyKey[];
  message?: string;
  keys?: readonly string[];
  errors?: readonly (readonly ZodIssueLike[])[];
}

function formatPath(path: readonly PropertyKey[] | undefined): string | null {
  if (!path || path.length === 0) {
    return null;
  }
  const formatted = path.map(String).join(".");
  return formatted.length > 0 ? formatted : null;
}

function reasonCodeFromMessage(message: string): SyncReasonCode | null {
  const prefixes: readonly SyncReasonCode[] = [
    SYNC_REASON_CODES.FORBIDDEN_FIELD,
    SYNC_REASON_CODES.SYNC_LIMIT_EXCEEDED,
    SYNC_REASON_CODES.UNSUPPORTED_OBJECT_TYPE,
  ];
  for (const code of prefixes) {
    if (message.startsWith(`${code}:`)) {
      return code;
    }
  }
  return null;
}

function collect(issues: readonly ZodIssueLike[], out: MappedSyncValidationIssue[]): void {
  for (const issue of issues) {
    if (issue.code === "unrecognized_keys" && Array.isArray(issue.keys) && issue.keys.length > 0) {
      for (const key of issue.keys) {
        out.push({
          reasonCode: SYNC_REASON_CODES.FORBIDDEN_FIELD,
          field: formatPath([...(issue.path ?? []), key]),
        });
      }
      continue;
    }
    if (issue.code === "invalid_union" && Array.isArray(issue.errors)) {
      const nested: MappedSyncValidationIssue[] = [];
      for (const branch of issue.errors) {
        collect(branch, nested);
      }
      if (nested.length > 0) {
        out.push(...nested);
      } else {
        out.push({ reasonCode: "VALIDATION_ERROR", field: formatPath(issue.path) });
      }
      continue;
    }
    const message = typeof issue.message === "string" ? issue.message : "";
    const mappedCode = reasonCodeFromMessage(message);
    out.push({
      reasonCode: mappedCode ?? "VALIDATION_ERROR",
      field: formatPath(issue.path),
    });
  }
}

export function mapSyncValidationIssues(
  error: Pick<ZodError, "issues"> | { issues: readonly ZodIssueLike[] },
): MappedSyncValidationIssue[] {
  const collected: MappedSyncValidationIssue[] = [];
  collect(error.issues as readonly ZodIssueLike[], collected);
  const seen = new Set<string>();
  const deduped: MappedSyncValidationIssue[] = [];
  for (const item of collected) {
    const key = `${item.reasonCode}|${item.field ?? ""}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(item);
    }
  }
  return deduped;
}

/** 取首个映射结果（供 API 层构造 `AppError.detail = { reasonCode, field }`）。 */
export function firstSyncValidationIssue(
  error: Pick<ZodError, "issues"> | { issues: readonly ZodIssueLike[] },
): MappedSyncValidationIssue {
  const issues = mapSyncValidationIssues(error);
  return issues[0] ?? { reasonCode: "VALIDATION_ERROR", field: null };
}
