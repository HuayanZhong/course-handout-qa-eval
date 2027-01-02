import { z } from "zod";

import { isoTimestampSchema } from "../structure/primitives.ts";

/** BFF 会话状态：`unavailable` = 认证能力未接入 / 读取失败，按未登录口径门控。 */
export const authSessionStatusSchema = z.enum(["authenticated", "anonymous", "unavailable"]);
export type AuthSessionStatus = z.infer<typeof authSessionStatusSchema>;

/** `status = "unavailable"` 时的可选原因：未配置 / 读取失败。 */
export const authUnavailableReasonSchema = z.enum(["NOT_CONFIGURED", "READ_FAILED"]);
export type AuthUnavailableReason = z.infer<typeof authUnavailableReasonSchema>;

export const authUserSchema = z
  .object({
    id: z.string().min(1),
    displayName: z.string().min(1).optional(),
    email: z.string().min(1).optional(),
  })
  .strict();
export type AuthUser = z.infer<typeof authUserSchema>;

export const authWorkspaceSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1).optional(),
  })
  .strict();
export type AuthWorkspace = z.infer<typeof authWorkspaceSchema>;

/** `GET /api/auth/session` / `POST /api/auth/login` / `POST /api/auth/logout` 响应。 */
export const authSessionSchema = z
  .object({
    status: authSessionStatusSchema,
    reason: authUnavailableReasonSchema.optional(), // 仅 status = "unavailable" 时允许
    user: authUserSchema.nullable(),
    workspace: authWorkspaceSchema.nullable(),
    /** 可选会话过期时间（ISO 字符串）；仅已认证会话允许。不含 token / cookie / refresh 字段（strict 拒绝）。 */
    expiresAt: isoTimestampSchema.optional(),
  })
  .strict()
  .superRefine((session, ctx) => {
    if (session.status !== "authenticated" && session.expiresAt !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["expiresAt"],
        message: "expiresAt is only allowed when status is authenticated",
      });
    }
    if (session.reason !== undefined && session.status !== "unavailable") {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message: "reason is only allowed when status is unavailable",
      });
    }
    if (session.status === "authenticated" && session.user === null) {
      ctx.addIssue({
        code: "custom",
        path: ["user"],
        message: "authenticated session requires non-null user",
      });
    }
    if (
      session.status !== "authenticated" &&
      (session.user !== null || session.workspace !== null)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["user"],
        message: "anonymous / unavailable session must have user and workspace = null",
      });
    }
  });
export type AuthSession = z.infer<typeof authSessionSchema>;

/** `POST /api/auth/login` 入参（P1；P0 fixture 入口可为空）。 */
export const authLoginRequestSchema = z
  .object({
    email: z.string().min(1),
    password: z.string().min(1),
  })
  .strict();
export type AuthLoginRequest = z.infer<typeof authLoginRequestSchema>;
