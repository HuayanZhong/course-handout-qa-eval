import type { ReactNode } from "react";

import { AppShell } from "@/features/shell/app-shell";

/** 工作区布局（FOMA-33 T3）：套全局壳（侧边导航 + 顶栏 + 上下文）。 */
export default function WorkspaceLayout({ children }: { children: ReactNode }): ReactNode {
  return <AppShell>{children}</AppShell>;
}
