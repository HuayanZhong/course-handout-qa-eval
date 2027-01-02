import { SetMetadata } from "@nestjs/common";

export const IS_PUBLIC_KEY = "handout:isPublic";

/** 白名单路由（如 `/health`）：跳过 Supabase JWT 守卫。 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
