import { z } from "zod";

/**
 * FOMA-30 桌面端领域明细枚举（仅分类码，不是顶层错误码列表）。
 * 顶层错误码唯一来源为 `errors/codes.ts` 的 `ERROR_CODES`；
 * 统一错误信封唯一来源为 `errors/app.ts` 的 `AppError`（`HandoutError` 已更名，不保留两套）。
 */

/** 导入阶段失败分类（`AppError.detail.errorType`，code 恒为 `IMPORT_REJECTED`）。 */
export const IMPORT_ERROR_TYPES = ["UNSUPPORTED_FORMAT", "EMPTY_FILE", "FILE_TOO_LARGE"] as const;
export const importErrorTypeSchema = z.enum(IMPORT_ERROR_TYPES);
export type ImportErrorType = z.infer<typeof importErrorTypeSchema>;

/** 解析阶段失败分类（`AppError.detail.errorType`，code 一般为 `PARSE_FAILED`）。 */
export const PARSE_ERROR_TYPES = [
  "CORRUPTED_FILE",
  "ENCRYPTED_FILE",
  "SCANNED_PDF_NO_TEXT",
  "NO_EXTRACTABLE_TEXT",
  "PARSE_TIMEOUT",
  "PARSE_INTERNAL_ERROR",
] as const;
export const parseErrorTypeSchema = z.enum(PARSE_ERROR_TYPES);
export type ParseErrorType = z.infer<typeof parseErrorTypeSchema>;

/** 校正 / 回退被拒绝的领域原因（`AppError.detail.reasonCode`，code 为 `CORRECTION_REJECTED`）。 */
export const CORRECTION_REJECT_REASONS = [
  "TARGET_IS_SELF_OR_DESCENDANT",
  "ILLEGAL_PARENT_CHILD",
  "ROOT_CANNOT_PROMOTE",
  "MERGE_REQUIRES_AT_LEAST_TWO_SIBLINGS",
  "MERGE_NOT_ADJACENT_SIBLINGS",
  "MERGE_CROSS_PARENT_FORBIDDEN",
  "MERGE_TYPE_MISMATCH",
  "DELETE_ONLY_HEADER_FOOTER_ALLOWED",
  "NODE_NOT_FOUND",
  "INSERT_INDEX_OUT_OF_RANGE",
  "DEMOTE_NO_PREVIOUS_HEADING_SIBLING",
  "REVERT_TARGET_INVALID",
  "NO_DELETE_CANDIDATES",
  "SELECTION_REQUIRED",
] as const;
export const correctionRejectReasonSchema = z.enum(CORRECTION_REJECT_REASONS);
export type CorrectionRejectReason = z.infer<typeof correctionRejectReasonSchema>;
