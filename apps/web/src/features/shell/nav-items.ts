import {
  BookOpen,
  ChartColumn,
  ClipboardList,
  Library,
  MessageSquareText,
  Settings,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

/** 侧边导航项（FOMA-33 计划 v2 §3.3 / AC-02）。 */
export interface ShellNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const SHELL_NAV_ITEMS: readonly ShellNavItem[] = [
  { href: "/handouts", label: "讲义工作台", icon: BookOpen },
  { href: "/knowledge-base", label: "知识库视图", icon: Library },
  { href: "/qa", label: "问答", icon: MessageSquareText },
  { href: "/evaluation", label: "评测", icon: ClipboardList },
  { href: "/reports", label: "报告", icon: ChartColumn },
  { href: "/settings", label: "设置", icon: Settings },
];

/** 当前路径命中的导航项（`/handouts/**` 归讲义工作台、`/reports/**` 归报告）。 */
export function isNavItemActive(href: string, pathname: string | null): boolean {
  if (pathname === null) {
    return false;
  }
  if (href === "/handouts") {
    return pathname === "/handouts" || pathname.startsWith("/handouts/");
  }
  if (href === "/reports") {
    return pathname === "/reports" || pathname.startsWith("/reports/");
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}
