import { randomUUID } from "node:crypto";

import { z } from "zod";

import { ApiError } from "./api-error";

/** 请求级身份上下文（由 Supabase JWT 守卫产出；不信任客户端自报身份）。 */
export interface RequestContext {
  requestId: string;
  userId: string;
  /** 本次请求选定的 workspace（RLS 事务与显式过滤均使用该值）。 */
  workspaceId: string;
  /** JWT claims 中全部可访问 workspace（`workspace_ids`）。 */
  workspaceIds: string[];
  roles: string[];
  /** 已验证的 JWT claims 原始对象：仅用于 RLS 事务 `request.jwt.claims`，不写入日志。 */
  claims: Record<string, unknown>;
}

interface RequestState {
  requestId: string;
  startedAt: number;
  context?: RequestContext;
}

export interface HttpRequestLike {
  headers?: Record<string, string | string[] | undefined>;
  route?: { path?: string };
  path?: string;
}

export interface HttpResponseLike {
  statusCode?: number;
}

const stateByRequest = new WeakMap<object, RequestState>();

/** 服务端为每个请求生成 requestId（不信任客户端传入）；同一请求对象复用同一 state。 */
export function ensureRequestState(request: object): RequestState {
  let state = stateByRequest.get(request);
  if (!state) {
    state = { requestId: randomUUID(), startedAt: Date.now() };
    stateByRequest.set(request, state);
  }
  return state;
}

export function getRequestId(request: object): string {
  return ensureRequestState(request).requestId;
}

export function getRequestStartedAt(request: object): number {
  return ensureRequestState(request).startedAt;
}

export function setRequestContext(request: object, context: RequestContext): void {
  const state = ensureRequestState(request);
  state.context = context;
}

export function getRequestContext(request: object): RequestContext | undefined {
  return stateByRequest.get(request)?.context;
}

export function asRequestObject(value: unknown): object {
  return typeof value === "object" && value !== null ? value : {};
}

const uuidSchema = z.string().uuid();

function isUuid(value: unknown): value is string {
  return uuidSchema.safeParse(value).success;
}

export function readSingleHeader(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value.length === 1 ? value[0] : undefined;
  }
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/**
 * 从已验证 claims 解析请求上下文并选定当前 workspace（design §3.5 / 架构师 C6-1）：
 * - P0 一用户一 workspace：`workspace_ids` 单值直接取（若同时带 `x-workspace-id` 必须等于该值）；
 * - 多 workspace：请求头 `x-workspace-id` 优先（必须 ∈ `workspace_ids`），否则取主 workspace claim
 *   `primary_workspace_id`（必须 ∈ `workspace_ids`）；都不满足 → `FORBIDDEN`；
 * - 缺失 / 空 `workspace_ids` → `FORBIDDEN`（不暴露资源存在性）。
 */
export function resolveRequestContext(
  claims: Record<string, unknown>,
  requestId: string,
  workspaceHeader?: string,
): RequestContext {
  const userId = claims.sub;
  if (!isUuid(userId)) {
    throw new ApiError("UNAUTHENTICATED");
  }

  const rawWorkspaceIds = claims.workspace_ids;
  if (!Array.isArray(rawWorkspaceIds)) {
    throw new ApiError("FORBIDDEN");
  }
  const workspaceIdSet = new Set<string>();
  for (const value of rawWorkspaceIds) {
    if (!isUuid(value)) {
      throw new ApiError("FORBIDDEN");
    }
    workspaceIdSet.add(value);
  }
  const workspaceIds = [...workspaceIdSet];
  if (workspaceIds.length === 0) {
    throw new ApiError("FORBIDDEN");
  }

  let workspaceId: string | undefined;
  if (workspaceHeader !== undefined) {
    const requested = workspaceHeader.trim();
    if (!isUuid(requested) || !workspaceIdSet.has(requested)) {
      throw new ApiError("FORBIDDEN");
    }
    workspaceId = requested;
  } else if (workspaceIds.length === 1) {
    workspaceId = workspaceIds[0];
  } else {
    const primary = claims.primary_workspace_id;
    if (isUuid(primary) && workspaceIdSet.has(primary)) {
      workspaceId = primary;
    }
  }
  if (workspaceId === undefined) {
    throw new ApiError("FORBIDDEN");
  }

  const roleSet = new Set<string>();
  const rawRoles = claims.roles;
  if (Array.isArray(rawRoles)) {
    for (const role of rawRoles) {
      if (typeof role === "string" && role.length > 0) {
        roleSet.add(role);
      }
    }
  } else if (typeof claims.role === "string" && claims.role.length > 0) {
    roleSet.add(claims.role);
  }

  return {
    requestId,
    userId,
    workspaceId,
    workspaceIds,
    roles: [...roleSet],
    claims,
  };
}
