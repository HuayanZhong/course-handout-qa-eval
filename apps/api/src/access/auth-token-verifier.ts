import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export interface VerifiedAuthClaims {
  claims: Record<string, unknown>;
}

/** JWT 校验抽象：默认实现经 Supabase Auth `getClaims`（JWKS / 非对称签名校验），测试可注入 mock。 */
export interface AuthTokenVerifier {
  verify(token: string): Promise<VerifiedAuthClaims | null>;
}

export const AUTH_TOKEN_VERIFIER = Symbol("AUTH_TOKEN_VERIFIER");

/**
 * 默认校验器：使用 `SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY`（公开值）调用
 * `supabase.auth.getClaims(token)` 校验签名与过期时间；不读取 secret key，不打印 token 或 claims。
 * 客户端延迟创建，避免无环境变量的 `/health` / 单测在启动期失败。
 */
export class SupabaseJwtVerifier implements AuthTokenVerifier {
  private client: SupabaseClient | null = null;

  private getClient(): SupabaseClient {
    if (this.client === null) {
      const url = process.env.SUPABASE_URL;
      const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
      if (!url || !publishableKey) {
        throw new Error("Supabase auth verification configuration is missing");
      }
      this.client = createClient(url, publishableKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      });
    }
    return this.client;
  }

  async verify(token: string): Promise<VerifiedAuthClaims | null> {
    const client = this.getClient();
    try {
      const { data, error } = await client.auth.getClaims(token);
      if (error || !data) {
        return null;
      }
      return { claims: data.claims as unknown as Record<string, unknown> };
    } catch {
      // 畸形 token / 不支持的签名算法等（getClaims 内部抛普通 Error）一律按无效凭证拒绝，
      // 不把校验异常升级为 500，也不记录 token 内容。
      return null;
    }
  }
}
