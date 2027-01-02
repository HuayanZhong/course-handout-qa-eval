import * as React from "react";

import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { NO_DATA_LABEL } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface ChartCardProps {
  title: string;
  description?: string;
  /** 卡片右上角操作区（如下载 PNG / CSV 按钮）。 */
  actions?: React.ReactNode;
  /** 无数据 / 样本不足：显示「暂无数据」且不渲染图表（不画 0 值图）。 */
  empty?: boolean;
  emptyMessage?: string;
  /** 图表说明 / 脚注（样本量、口径等）。 */
  footnote?: string;
  className?: string;
  children: React.ReactNode;
}

/** 图表卡片：统一标题、说明、操作区、空数据占位与脚注（FOMA-33 T3 图表封装）。 */
export function ChartCard({
  title,
  description,
  actions,
  empty = false,
  emptyMessage = NO_DATA_LABEL,
  footnote,
  className,
  children,
}: ChartCardProps): React.ReactNode {
  return (
    <Card data-slot="chart-card" className={cn("gap-4", className)}>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        {description === undefined ? null : <CardDescription>{description}</CardDescription>}
        {actions === undefined ? null : <CardAction>{actions}</CardAction>}
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {empty ? (
          <div
            data-slot="chart-empty"
            className="flex min-h-40 items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground"
          >
            {emptyMessage}
          </div>
        ) : (
          children
        )}
        {footnote === undefined ? null : (
          <p className="text-xs text-muted-foreground">{footnote}</p>
        )}
      </CardContent>
    </Card>
  );
}
