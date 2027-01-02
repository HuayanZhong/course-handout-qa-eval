import * as React from "react";

import { Badge } from "@/components/ui/badge";
import type { StatusCopy, StatusTone } from "@/lib/status-copy";
import { cn } from "@/lib/utils";

/**
 * 状态徽标（FOMA-33 计划 v2 §3.5.4）：文字 + 图标 + 语义色三通道并行，不只靠颜色区分状态；
 * 语义色只引用 `globals.css` 的 `--status-*` 主题变量（经 `@theme inline` 映射为 `status-*` 工具类）。
 */
export const STATUS_TONE_CLASSES: Record<StatusTone, string> = {
  neutral: "border-status-neutral/30 bg-status-neutral/10 text-status-neutral",
  muted: "border-status-muted/30 bg-status-muted/10 text-status-muted",
  info: "border-status-info/30 bg-status-info/10 text-status-info",
  success: "border-status-success/30 bg-status-success/10 text-status-success",
  warning: "border-status-warning/30 bg-status-warning/10 text-status-warning",
  danger: "border-status-danger/30 bg-status-danger/10 text-status-danger",
};

export interface StatusBadgeProps {
  copy: StatusCopy;
  /** 可访问名称前缀（如「解析状态」），帮助读屏用户理解状态维度。 */
  contextLabel?: string;
  showIcon?: boolean;
  className?: string;
}

export function StatusBadge({
  copy,
  contextLabel,
  showIcon = true,
  className,
}: StatusBadgeProps): React.ReactNode {
  const Icon = copy.icon;
  return (
    <Badge
      variant="outline"
      className={cn("gap-1 font-medium", STATUS_TONE_CLASSES[copy.tone], className)}
      aria-label={contextLabel === undefined ? undefined : `${contextLabel}：${copy.label}`}
      title={copy.label}
    >
      {showIcon ? <Icon aria-hidden="true" data-icon="inline-start" /> : null}
      <span>{copy.label}</span>
    </Badge>
  );
}
