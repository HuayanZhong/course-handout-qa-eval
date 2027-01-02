import type { ReactNode } from "react";

/** 认证路由组布局：独立极简布局（不套全局壳，FOMA-33 计划 v2 §3.3）。 */
export default function AuthLayout({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 p-6">{children}</div>
  );
}
