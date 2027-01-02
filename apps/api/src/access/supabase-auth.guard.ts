import { type CanActivate, type ExecutionContext, Inject, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";

import { ApiError } from "./api-error";
import { type AuthTokenVerifier, AUTH_TOKEN_VERIFIER } from "./auth-token-verifier";
import { IS_PUBLIC_KEY } from "./public.decorator";
import {
  ensureRequestState,
  getRequestId,
  type HttpRequestLike,
  readSingleHeader,
  resolveRequestContext,
  setRequestContext,
} from "./request-context";

const BEARER_PATTERN = /^Bearer\s+(\S+)$/i;

function extractBearerToken(authorization: string | undefined): string | null {
  if (!authorization) {
    return null;
  }
  const match = BEARER_PATTERN.exec(authorization.trim());
  return match?.[1] ?? null;
}

/**
 * 全局 Supabase JWT 守卫（AC-01 / AC-02）：
 * - `@Public()` 路由（`/health`）白名单放行，不触达 DB / 模型；
 * - 其余路由要求 `Authorization: Bearer <Supabase JWT>`，校验失败返回 `UNAUTHENTICATED`；
 * - 校验成功后解析 `RequestContext`（userId / workspaceId / roles / claims）并挂到请求对象；
 * - 不记录 Authorization / token / claims 内容。
 */
@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(AUTH_TOKEN_VERIFIER) private readonly verifier: AuthTokenVerifier,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<HttpRequestLike>();
    ensureRequestState(request);

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const Authorization = readSingleHeader(request.headers?.authorization);
    const token = extractBearerToken(Authorization);
    if (!token) {
      throw new ApiError("UNAUTHENTICATED");
    }

    const verified = await this.verifier.verify(token);
    if (!verified) {
      throw new ApiError("UNAUTHENTICATED");
    }

    const requestId = getRequestId(request);
    const workspaceHeader = readSingleHeader(request.headers?.["x-workspace-id"]);
    const requestContext = resolveRequestContext(verified.claims, requestId, workspaceHeader);
    setRequestContext(request, requestContext);
    return true;
  }
}
