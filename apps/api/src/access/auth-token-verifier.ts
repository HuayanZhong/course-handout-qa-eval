import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export interface VerifiedAuthClaims {
  claims: Record<string, unknown>;
}

/** JWT 校验抽象：默认实现经 Supabase Auth `getClaims`（JWKS / 非对称签名校验），测试可注入 mock。 */
export interface AuthTokenVerifier {
  verify(token: string): Promise<VerifiedAuthClaims | null>;
}

export const AUTH_TOKEN_VERIFIER = Symbol("AUTH_TOKEN_VERIFIER");

/** Supabase JWT 校验所需配置（来自入口校验后的运行配置，不在 verifier 内读 `process.env`）。 */
export interface SupabaseJwtVerifierConfig {
  supabaseUrl: string;
  publishableKey: string;
}

/**
 * 默认校验器：使用 `SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY`（公开值）调用
 * `supabase.auth.getClaims(token)` 校验签名与过期时间；不读取 secret key，不打印 token 或 claims。
 * 客户端延迟创建（构造时不校验、不建连），仅在首次 `verify` 时按注入配置创建；
 * 未注入配置（如无 env 的单测 / AppModule 默认形态）首次调用 `verify` 抛出配置缺失错误。
 */
export class SupabaseJwtVerifier implements AuthTokenVerifier {
  private client: SupabaseClient | null = null;

  constructor(private readonly config: SupabaseJwtVerifierConfig | null = null) {}

  private getClient(): SupabaseClient {
    if (this.client === null) {
      if (
        this.config === null ||
        this.config.supabaseUrl.length === 0 ||
        this.config.publishableKey.length === 0
      ) {
        throw new Error("Supabase auth verification configuration is missing");
      }
      this.client = createClient(this.config.supabaseUrl, this.config.publishableKey, {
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
    let client: SupabaseClient;
    try {
      client = this.getClient();
    } catch {
      // fail-closed：未注入配置时按无效凭证拒绝（UNAUTHENTICATED），不把配置缺失升级为 500。
      return null;
    }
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
