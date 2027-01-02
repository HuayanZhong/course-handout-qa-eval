/**
 * BFF 会话读取（FOMA-33 计划 v2 §3.7）。
 *
 * - P0（本切片）：fixture 模式返回夹具会话（已登录的合成样例用户）；真实模式认证未接入，
 *   返回 `{ status: "unavailable", reason: "NOT_CONFIGURED", user: null, workspace: null }`（按未登录口径门控）；
 * - P1：接入 `@supabase/ssr` + `@supabase/supabase-js`（publishable key，仅 BFF 域）管理 httpOnly Cookie 与刷新；
 *   access token 仅在服务端内存 / Cookie，不下发渲染端、不写日志、不进 DOM。
 */
import { authSessionSchema, type AuthSession } from "@handout/contracts";

import { isServerFixtureMode } from "../fixtures/gate";
import { fixtureAuthSession } from "../fixtures/responses";

export const BFF_SESSION_COOKIE_NAME = "handout-bff-session";

export interface BffSessionContext {
  session: AuthSession;
  /** Supabase JWT（仅服务端内存 / Cookie）；P0 恒为 null，P1 由 `@supabase/ssr` 填充。 */
  accessToken: string | null;
}

/** 认证能力未接入 / 未配置时的会话（按未登录口径门控）。 */
export function createUnavailableAuthSession(): AuthSession {
  return authSessionSchema.parse({
    status: "unavailable",
    reason: "NOT_CONFIGURED",
    user: null,
    workspace: null,
  });
}

/** 会话读取失败时的会话（按未登录口径门控）。 */
export function createReadFailedAuthSession(): AuthSession {
  return authSessionSchema.parse({
    status: "unavailable",
    reason: "READ_FAILED",
    user: null,
    workspace: null,
  });
}

/** 读取当前 BFF 会话（服务端专用；不向前端暴露 token）。 */
export async function getBffSession(): Promise<BffSessionContext> {
  if (isServerFixtureMode()) {
    return { session: fixtureAuthSession(), accessToken: null };
  }
  // P1：@supabase/ssr 会话读取与刷新在此接入；P0 无 Supabase 依赖，恒返回未配置。
  return { session: createUnavailableAuthSession(), accessToken: null };
}

export function isAuthenticatedSession(session: AuthSession): boolean {
  return session.status === "authenticated";
}
